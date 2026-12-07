using System.Diagnostics;

namespace GEMI.SharedUI.Reports;

/// <summary>Aucun navigateur Edge/Chrome sur le serveur : l'appelant propose l'impression (« Enregistrer en PDF »).</summary>
public sealed class PdfBrowserMissingException() : Exception("No Edge/Chrome executable found for PDF rendering");

/// <summary>
/// HTML → PDF côté serveur, hors ligne (portage de lib/report-pdf.js) : la page est rendue par le navigateur
/// Chromium déjà présent sur le poste Windows (Microsoft Edge, sinon Google Chrome) en mode headless,
/// avec la mise en forme arabe / RTL du navigateur. GEMI_PDF_BROWSER peut désigner un autre exécutable.
/// </summary>
public static class ReportPdf
{
    private static readonly TimeSpan RenderTimeout = TimeSpan.FromSeconds(90);

    private static IEnumerable<string> BrowserCandidates()
    {
        var custom = Environment.GetEnvironmentVariable("GEMI_PDF_BROWSER");
        if (!string.IsNullOrWhiteSpace(custom)) yield return custom;
        var roots = new[]
        {
            Environment.GetEnvironmentVariable("PROGRAMFILES(X86)"),
            Environment.GetEnvironmentVariable("PROGRAMFILES"),
            Environment.GetEnvironmentVariable("LOCALAPPDATA"),
        }.Where(r => !string.IsNullOrEmpty(r)).Cast<string>().ToList();
        foreach (var root in roots) yield return Path.Combine(root, "Microsoft", "Edge", "Application", "msedge.exe");
        foreach (var root in roots) yield return Path.Combine(root, "Google", "Chrome", "Application", "chrome.exe");
        yield return "/usr/bin/microsoft-edge";
        yield return "/usr/bin/google-chrome";
        yield return "/usr/bin/chromium";
        yield return "/usr/bin/chromium-browser";
        yield return "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge";
        yield return "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    }

    public static string? FindBrowser() => BrowserCandidates().FirstOrDefault(File.Exists);

    /// <summary>html : document complet, déjà échappé. Renvoie les octets du PDF.</summary>
    public static async Task<byte[]> HtmlToPdfAsync(string html, CancellationToken cancellationToken = default)
    {
        var browser = FindBrowser() ?? throw new PdfBrowserMissingException();
        var workDir = Path.Combine(Path.GetTempPath(), $"gemi-report-{Guid.NewGuid():N}");
        Directory.CreateDirectory(workDir);
        var htmlPath = Path.Combine(workDir, "report.html");
        var pdfPath = Path.Combine(workDir, "report.pdf");
        try
        {
            await File.WriteAllTextAsync(htmlPath, html, System.Text.Encoding.UTF8, cancellationToken);
            var start = new ProcessStartInfo(browser)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = true,
                RedirectStandardOutput = false,
            };
            foreach (var arg in new[]
            {
                "--headless=new",
                "--disable-gpu",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-extensions",
                "--disable-sync",
                // Les scripts restent actifs : sans eux --print-to-pdf n'écrit rien. L'état porte une CSP sans script.
                "--no-pdf-header-footer",
                "--print-to-pdf-no-header",
                $"--user-data-dir={Path.Combine(workDir, "profile")}",
                $"--print-to-pdf={pdfPath}",
                new Uri(htmlPath).AbsoluteUri,
            })
            {
                start.ArgumentList.Add(arg);
            }

            using var process = Process.Start(start) ?? throw new InvalidOperationException("PDF renderer could not start");
            var stderr = process.StandardError.ReadToEndAsync(cancellationToken);
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(RenderTimeout);
            try
            {
                await process.WaitForExitAsync(timeout.Token);
            }
            catch (OperationCanceledException)
            {
                try { process.Kill(entireProcessTree: true); } catch (InvalidOperationException) { }
                throw new TimeoutException("PDF rendering timed out");
            }
            if (process.ExitCode != 0)
            {
                var error = await stderr;
                throw new InvalidOperationException($"PDF renderer exited with code {process.ExitCode}: {error[^Math.Min(error.Length, 4000)..].Trim()}");
            }
            return await File.ReadAllBytesAsync(pdfPath, cancellationToken);
        }
        finally
        {
            // Le navigateur peut garder son profil verrouillé un instant après sa sortie.
            for (var attempt = 0; attempt < 5; attempt++)
            {
                try
                {
                    if (Directory.Exists(workDir)) Directory.Delete(workDir, recursive: true);
                    break;
                }
                catch (IOException) { await Task.Delay(200, CancellationToken.None); }
                catch (UnauthorizedAccessException) { await Task.Delay(200, CancellationToken.None); }
            }
        }
    }
}
