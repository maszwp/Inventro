using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: AssemblyTitle("Inventro Offline Setup")]
[assembly: AssemblyProduct("Inventro")]
[assembly: AssemblyDescription("Installs the complete offline store for Windows x64")]
[assembly: AssemblyVersion("2.0.0.0")]
[assembly: AssemblyFileVersion("2.0.0.0")]

internal static class Setup
{
    [STAThread]
    private static int Main(string[] args)
    {
        bool silent = Array.Exists(args, arg => arg.Equals("--silent", StringComparison.OrdinalIgnoreCase));
        bool uninstall = false;
        string testRoot = null;
        string temporary = Path.Combine(Path.GetTempPath(), "Inventro-Setup-" + Guid.NewGuid().ToString("N"));
        string engine = Path.Combine(temporary, "Install.ps1");
        string archive = Path.Combine(temporary, "payload.zip");
        try
        {
            for (int i = 0; i < args.Length; i++)
            {
                switch (args[i].ToLowerInvariant())
                {
                    case "--silent": break;
                    case "--uninstall": uninstall = true; break;
                    case "--test-root":
                        if (++i >= args.Length || String.IsNullOrWhiteSpace(args[i]))
                            throw new ArgumentException("--test-root requires a subfolder of TEMP.");
                        testRoot = Path.GetFullPath(args[i]);
                        break;
                    default: throw new ArgumentException("Unknown option: " + args[i]);
                }
            }
            if (!uninstall && !Environment.Is64BitOperatingSystem)
                throw new PlatformNotSupportedException("This edition of Inventro requires 64-bit Windows.");
            Action install = delegate
            {
                Directory.CreateDirectory(temporary);
                Extract("Install.ps1", engine);
                if (!uninstall) Extract("payload.zip", archive);
                string shell = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System),
                    @"WindowsPowerShell\v1.0\powershell.exe");
                string command = "-NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File " + QuotedPath(engine) + " -Silent";
                command += uninstall ? " -Uninstall" : " -Archive " + QuotedPath(archive);
                if (testRoot != null) command += " -TestRoot " + QuotedPath(testRoot);
                using (Process worker = Process.Start(new ProcessStartInfo(shell, command) {
                    UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true
                }))
                {
                    string detail = worker.StandardError.ReadToEnd();
                    worker.WaitForExit();
                    if (worker.ExitCode != 0)
                        throw new IOException(String.IsNullOrWhiteSpace(detail) ? "Setup could not finish." : detail.Trim());
                }
            };
            if (silent) { install(); return 0; }
            Application.EnableVisualStyles();
            string prompt = uninstall ? "Uninstall Inventro? Your saved store and orders will be kept."
                : "Install Inventro for this Windows account and open the offline store?";
            if (MessageBox.Show(prompt, "Inventro Setup", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK)
                return 2;
            using (var progress = new Form {
                Text = "Inventro Setup", StartPosition = FormStartPosition.CenterScreen,
                ClientSize = new Size(420, 88), FormBorderStyle = FormBorderStyle.FixedDialog,
                ControlBox = false, Font = SystemFonts.MessageBoxFont, Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath)
            })
            {
                progress.Controls.Add(new Label { Text = uninstall ? "Uninstalling Inventro…" : "Installing the offline store…",
                    AutoSize = true, Location = new Point(18, 15) });
                progress.Controls.Add(new ProgressBar { Style = ProgressBarStyle.Marquee, Location = new Point(18, 48), Size = new Size(384, 17) });
                Exception failure = null;
                progress.Shown += async delegate {
                    try { await Task.Run(install); } catch (Exception error) { failure = error; }
                    finally { progress.Close(); }
                };
                Application.Run(progress);
                if (failure != null) throw failure;
            }
            if (!uninstall) {
                string baseDir = testRoot ?? Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                string appExe = Path.Combine(baseDir, "Programs", "Inventro", "Inventro.exe");
                Process.Start(new ProcessStartInfo(appExe) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(appExe) });
            }
            return 0;
        }
        catch (Exception ex)
        {
            if (silent) File.AppendAllText(Path.Combine(Path.GetTempPath(), "Inventro-Setup.log"),
                DateTime.UtcNow.ToString("o") + " " + ex.Message + Environment.NewLine);
            else MessageBox.Show(ex.Message, "Inventro Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        finally
        {
            try { File.Delete(engine); File.Delete(archive); Directory.Delete(temporary); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    private static string QuotedPath(string path)
    {
        // Windows file names cannot contain quotes. Trim extra slashes before the closing quote.
        return "\"" + path.TrimEnd('\\', '/') + "\"";
    }

    private static void Extract(string name, string target)
    {
        using (Stream input = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using (FileStream output = new FileStream(target, FileMode.CreateNew, FileAccess.Write))
            input.CopyTo(output);
    }
}
