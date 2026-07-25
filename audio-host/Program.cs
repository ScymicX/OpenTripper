using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.FileProviders;
using NAudio.Dsp;
using NAudio.Wave;

const int port = 8765;
var distPath = FindDistPath();
var jsonOptions = new JsonSerializerOptions
{
    PropertyNamingPolicy = JsonNamingPolicy.CamelCase
};
var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls($"http://127.0.0.1:{port}");

var app = builder.Build();
var sockets = new ConcurrentDictionary<Guid, WebSocket>();
using var analyzer = new SystemAudioAnalyzer();

app.UseWebSockets();
app.UseDefaultFiles(new DefaultFilesOptions
{
    FileProvider = new PhysicalFileProvider(distPath)
});
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new PhysicalFileProvider(distPath)
});
app.Map("/audio", async context =>
{
    if (!context.WebSockets.IsWebSocketRequest)
    {
        context.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }

    var socket = await context.WebSockets.AcceptWebSocketAsync();
    var id = Guid.NewGuid();
    sockets[id] = socket;

    try
    {
        var buffer = new byte[1];
        while (socket.State == WebSocketState.Open)
        {
            var result = await socket.ReceiveAsync(buffer, context.RequestAborted);
            if (result.MessageType == WebSocketMessageType.Close)
            {
                break;
            }
        }
    }
    catch (OperationCanceledException)
    {
        // The browser disconnected.
    }
    finally
    {
        sockets.TryRemove(id, out _);
        if (socket.State is WebSocketState.Open or WebSocketState.CloseReceived)
        {
            await socket.CloseAsync(
                WebSocketCloseStatus.NormalClosure,
                "Visualizer disconnected",
                CancellationToken.None);
        }

        socket.Dispose();
    }
});

analyzer.LevelsAvailable += levels => _ = BroadcastLevelsAsync(levels);
analyzer.Start();

Console.WriteLine();
Console.WriteLine("Open Tripper audio is actief.");
Console.WriteLine("Alleen frequentiewaarden worden lokaal gedeeld via:");
Console.WriteLine($"ws://127.0.0.1:{port}/audio");
Console.WriteLine($"Open de visualizer: http://127.0.0.1:{port}");
Console.WriteLine("Druk Ctrl+C om te stoppen.");

await app.RunAsync();

async Task BroadcastLevelsAsync(AudioLevels levels)
{
    var payload = Encoding.UTF8.GetBytes(
        JsonSerializer.Serialize(levels, jsonOptions));
    var segment = new ArraySegment<byte>(payload);

    foreach (var (id, socket) in sockets)
    {
        if (socket.State != WebSocketState.Open)
        {
            sockets.TryRemove(id, out _);
            continue;
        }

        try
        {
            await socket.SendAsync(
                segment,
                WebSocketMessageType.Text,
                true,
                CancellationToken.None);
        }
        catch (WebSocketException)
        {
            sockets.TryRemove(id, out _);
        }
    }
}

static string FindDistPath()
{
    var directory = new DirectoryInfo(Directory.GetCurrentDirectory());

    while (directory is not null)
    {
        var candidate = Path.Combine(directory.FullName, "dist");
        if (File.Exists(Path.Combine(candidate, "index.html")))
        {
            return candidate;
        }

        directory = directory.Parent;
    }

    throw new DirectoryNotFoundException(
        "De map dist ontbreekt. Voer eerst 'npm run build' uit.");
}

internal sealed class SystemAudioAnalyzer : IDisposable
{
    private const int FftSize = 1024;
    private const int FftExponent = 10;
    private readonly object sampleLock = new();
    private readonly float[] samples = new float[FftSize];
    private readonly Complex[] fftBuffer = new Complex[FftSize];
    private readonly Timer updateTimer;
    private WasapiLoopbackCapture? capture;
    private int writePosition;
    private int sampleRate;
    private int channels;

    public SystemAudioAnalyzer()
    {
        updateTimer = new Timer(
            _ => PublishLevels(),
            null,
            Timeout.Infinite,
            Timeout.Infinite);
    }

    public event Action<AudioLevels>? LevelsAvailable;

    public void Start()
    {
        capture = new WasapiLoopbackCapture();
        sampleRate = capture.WaveFormat.SampleRate;
        channels = capture.WaveFormat.Channels;

        if (capture.WaveFormat.Encoding != WaveFormatEncoding.IeeeFloat ||
            capture.WaveFormat.BitsPerSample != 32)
        {
            throw new NotSupportedException(
                $"Onverwacht Windows-audioformaat: {capture.WaveFormat}.");
        }

        capture.DataAvailable += HandleDataAvailable;
        capture.RecordingStopped += HandleRecordingStopped;
        capture.StartRecording();
        updateTimer.Change(TimeSpan.Zero, TimeSpan.FromMilliseconds(20));

        Console.WriteLine($"Audioapparaat: {capture.WaveFormat}");
    }

    public void Dispose()
    {
        updateTimer.Dispose();

        if (capture is null)
        {
            return;
        }

        capture.DataAvailable -= HandleDataAvailable;
        capture.RecordingStopped -= HandleRecordingStopped;
        capture.StopRecording();
        capture.Dispose();
        capture = null;
    }

    private void HandleDataAvailable(object? sender, WaveInEventArgs eventArgs)
    {
        var frameSize = sizeof(float) * channels;
        var frameCount = eventArgs.BytesRecorded / frameSize;

        lock (sampleLock)
        {
            for (var frame = 0; frame < frameCount; frame++)
            {
                var frameOffset = frame * frameSize;
                var monoSample = 0f;

                for (var channel = 0; channel < channels; channel++)
                {
                    monoSample += BitConverter.ToSingle(
                        eventArgs.Buffer,
                        frameOffset + channel * sizeof(float));
                }

                samples[writePosition] = monoSample / channels;
                writePosition = (writePosition + 1) % FftSize;
            }
        }
    }

    private void HandleRecordingStopped(object? sender, StoppedEventArgs eventArgs)
    {
        if (eventArgs.Exception is not null)
        {
            Console.Error.WriteLine(
                $"Windows-audio is gestopt: {eventArgs.Exception.Message}");
        }
    }

    private void PublishLevels()
    {
        double squareSum = 0;

        lock (sampleLock)
        {
            for (var index = 0; index < FftSize; index++)
            {
                var sample = samples[(writePosition + index) % FftSize];
                var windowed = sample * FastFourierTransform.HammingWindow(
                    index,
                    FftSize);

                fftBuffer[index].X = (float)windowed;
                fftBuffer[index].Y = 0;
                squareSum += sample * sample;
            }
        }

        FastFourierTransform.FFT(true, FftExponent, fftBuffer);

        var levels = new AudioLevels(
            Volume: Math.Clamp(Math.Sqrt(squareSum / FftSize) * 2.5, 0, 1),
            Bass: GetBandAverage(20, 250),
            LowMid: GetBandAverage(250, 500),
            Mid: GetBandAverage(500, 2000),
            HighMid: GetBandAverage(2000, 6000),
            Treble: GetBandAverage(6000, 16000));

        LevelsAvailable?.Invoke(levels);
    }

    private double GetBandAverage(double minFrequency, double maxFrequency)
    {
        var start = Math.Max(
            1,
            (int)Math.Floor(minFrequency * FftSize / sampleRate));
        var end = Math.Min(
            FftSize / 2,
            (int)Math.Ceiling(maxFrequency * FftSize / sampleRate));

        if (end <= start)
        {
            return 0;
        }

        double sum = 0;
        for (var index = start; index < end; index++)
        {
            var real = fftBuffer[index].X;
            var imaginary = fftBuffer[index].Y;
            var magnitude = Math.Sqrt(real * real + imaginary * imaginary);
            var decibels = 20 * Math.Log10(Math.Max(magnitude, 0.00001));
            sum += Math.Clamp((decibels + 80) / 70, 0, 1);
        }

        return sum / (end - start);
    }

}

internal sealed record AudioLevels(
    double Volume,
    double Bass,
    double LowMid,
    double Mid,
    double HighMid,
    double Treble);
