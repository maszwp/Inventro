using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Inventro")]
[assembly: AssemblyProduct("Inventro")]
[assembly: AssemblyDescription("Desktop client for a shared Inventro store")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace Inventro.Windows
{
    internal static class App
    {
        internal static readonly string InstallDir = AppDomain.CurrentDomain.BaseDirectory;
        internal const int MinimumBrowserMajor = 111;

        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length > 0 && args[0] == "--validate-url")
            {
                Uri parsed;
                return args.Length == 2 && ServiceAddress.TryParse(args[1], out parsed) ? 0 : 2;
            }
            bool settings = args.Length == 1 && args[0] == "--settings";
            if (!settings && args.Length != 0) return 2;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                string dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "InventroClient");
                string config = Path.Combine(dataDir, "service-url.txt");
                Uri address = ServiceAddress.Read(config) ?? ServiceAddress.Read(Path.Combine(InstallDir, "service-url.txt"));
                if (settings)
                {
                    if (!EditAddress(null, config, ref address)) return 0;
                    SetMode(dataDir, "live");
                    return 0;
                }
                string modeFile = Path.Combine(dataDir, "mode.txt");
                if (File.Exists(modeFile) && File.ReadAllText(modeFile).Trim() == "device") address = null;
                using (var window = new StoreWindow(address ?? DeviceFiles.Home, dataDir, config)) Application.Run(window);
                return 0;
            }
            catch (Exception error)
            {
                MessageBox.Show("Inventro could not start.\n\n" + error.Message, "Inventro", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }

        internal static void SetMode(string dataDir, string mode)
        {
            Directory.CreateDirectory(dataDir);
            File.WriteAllText(Path.Combine(dataDir, "mode.txt"), mode);
        }

        internal static bool EditAddress(IWin32Window owner, string config, ref Uri address)
        {
            using (var form = new AddressForm(config, address))
            {
                if (form.ShowDialog(owner) != DialogResult.OK) return false;
                address = form.Address;
                return true;
            }
        }

        internal static bool OpenBrowser(IWin32Window owner, Uri address, string dataDir, bool appWindow)
        {
            try
            {
                if (appWindow)
                {
                    foreach (var root in new[] {Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.LocalApplicationData})
                    {
                        foreach (string relative in new[] {@"Microsoft\Edge\Application\msedge.exe", @"Google\Chrome\Application\chrome.exe"})
                        {
                            string browser = Path.Combine(Environment.GetFolderPath(root), relative);
                            if (!File.Exists(browser) || FileVersionInfo.GetVersionInfo(browser).FileMajorPart < MinimumBrowserMajor) continue;
                            string profile = Path.GetFileNameWithoutExtension(browser) == "chrome" ? "Chrome" : "Edge";
                            var start = new ProcessStartInfo(browser, "--app=\"" + address.AbsoluteUri + "\" --user-data-dir=\"" + Path.Combine(dataDir, profile) + "\"");
                            start.UseShellExecute = false;
                            try { Process.Start(start); return true; }
                            catch (System.ComponentModel.Win32Exception) { }
                        }
                    }
                }
                Process.Start(new ProcessStartInfo(address.AbsoluteUri) { UseShellExecute = true });
                return true;
            }
            catch (Exception error)
            {
                MessageBox.Show(owner, "Windows could not open the store in a browser.\n\n" + error.Message, "Inventro", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return false;
            }
        }
    }

    internal sealed class AddressForm : Form
    {
        internal Uri Address { get; private set; }

        internal AddressForm(string config, Uri current)
        {
            Text = "Inventro service address";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Font = SystemFonts.MessageBoxFont;
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            AutoScaleMode = AutoScaleMode.Font;
            ClientSize = new Size(484, 210);

            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 5, Padding = new Padding(18) };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 26));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 24));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 32));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 32));
            layout.Controls.Add(new Label { Text = "Enter the public HTTPS address supplied by your store administrator.", AutoSize = true }, 0, 0);
            layout.Controls.Add(new Label { Text = "Store address", AutoSize = true }, 0, 1);
            var input = new TextBox { Text = current == null ? "https://" : current.AbsoluteUri, Dock = DockStyle.Fill, MaxLength = 2048, AccessibleName = "Store address" };
            layout.Controls.Add(input, 0, 2);
            var error = new Label { ForeColor = Color.Firebrick, Dock = DockStyle.Fill, AccessibleName = "Address error" };
            layout.Controls.Add(error, 0, 3);
            var actions = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, Dock = DockStyle.Fill, WrapContents = false };
            var save = new Button { Text = "Save", AutoSize = true };
            var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, AutoSize = true };
            actions.Controls.Add(save);
            actions.Controls.Add(cancel);
            layout.Controls.Add(actions, 0, 4);
            Controls.Add(layout);
            AcceptButton = save;
            CancelButton = cancel;
            Shown += delegate { input.Focus(); input.SelectionStart = input.TextLength; };
            save.Click += delegate {
                Uri parsed;
                if (!ServiceAddress.TryParse(input.Text, out parsed))
                {
                    error.Text = "Use a public HTTPS address without a sign-in, query string or fragment.";
                    input.Focus();
                    return;
                }
                try
                {
                    ServiceAddress.Save(config, parsed);
                    Address = parsed;
                    DialogResult = DialogResult.OK;
                }
                catch (Exception failure) { error.Text = "Could not save this address. " + failure.Message; }
            };
        }
    }
}
