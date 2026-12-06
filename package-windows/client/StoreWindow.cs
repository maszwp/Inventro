using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Inventro.Windows
{
    internal sealed class StoreWindow : Form
    {
        private readonly WebView2 browser = new WebView2 { Dock = DockStyle.Fill };
        private readonly ToolStripLabel status = new ToolStripLabel();
        private readonly string dataDir;
        private readonly string config;
        private Uri address;
        private DeviceFiles deviceFiles;
        private bool external;

        internal StoreWindow(Uri service, string directory, string configFile)
        {
            address = service;
            dataDir = directory;
            config = configFile;
            Text = "Inventro";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            AutoScaleMode = AutoScaleMode.Dpi;
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1160, 800);
            MinimumSize = new Size(540, 380);
            var bar = new ToolStrip { GripStyle = ToolStripGripStyle.Hidden, Dock = DockStyle.Top };
            bar.Items.Add("Home", null, delegate { NavigateHome(); });
            bar.Items.Add("Offline demo", null, delegate {
                App.SetMode(dataDir, "device");
                address = DeviceFiles.Home;
                NavigateHome();
            });
            bar.Items.Add("Reload", null, delegate { if (browser.CoreWebView2 != null) browser.Reload(); });
            bar.Items.Add("Service address", null, delegate {
                Uri saved = ServiceAddress.Read(config);
                if (App.EditAddress(this, config, ref saved)) {
                    App.SetMode(dataDir, "live");
                    address = saved;
                    NavigateHome();
                }
            });
            bar.Items.Add("Open in browser", null, delegate { App.OpenBrowser(this, address, dataDir, false); });
            status.Alignment = ToolStripItemAlignment.Right;
            status.Text = address.Host;
            bar.Items.Add(status);
            Controls.Add(browser);
            Controls.Add(bar);
            Shown += async delegate { await StartBrowser(); };
            FormClosed += delegate { if (deviceFiles != null) deviceFiles.Dispose(); };
        }

        private async Task StartBrowser()
        {
            try
            {
                string architecture = Environment.Is64BitProcess ?
                    (String.Equals(Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE"), "ARM64", StringComparison.OrdinalIgnoreCase) ? "arm64" : "x64") : "x86";
                CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(App.InstallDir, "runtimes", "win-" + architecture, "native"));
                string runtime = CoreWebView2Environment.GetAvailableBrowserVersionString(null);
                int major;
                if (!Int32.TryParse(runtime.Split('.')[0], out major) || major < App.MinimumBrowserMajor)
                {
                    UseExternalWindow();
                    return;
                }
                var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(dataDir, "WebView2"), null);
                if (IsDisposed || Disposing) return;
                await browser.EnsureCoreWebView2Async(environment);
                if (IsDisposed || Disposing) return;
                var core = browser.CoreWebView2;
                core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs args) {
                    Uri target;
                    if (Uri.TryCreate(args.Uri, UriKind.Absolute, out target) && SameOrigin(target)) return;
                    args.Cancel = true;
                    if (args.IsUserInitiated) TryExternal(args.Uri);
                };
                core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs args) {
                    args.Handled = true;
                    if (!args.IsUserInitiated) return;
                    Uri target;
                    if (Uri.TryCreate(args.Uri, UriKind.Absolute, out target) && SameOrigin(target)) core.Navigate(target.AbsoluteUri);
                    else TryExternal(args.Uri);
                };
                core.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs args) {
                    if (args.IsSuccess) status.Text = address.Host;
                    else if (args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) status.Text = "Unable to load · " + address.Host;
                };
                NavigateHome();
            }
            catch (Exception)
            {
                if (!IsDisposed && !Disposing) UseExternalWindow();
            }
        }

        private bool SameOrigin(Uri target)
        {
            return target.Scheme == address.Scheme && target.UserInfo.Length == 0 &&
                String.Equals(target.IdnHost, address.IdnHost, StringComparison.OrdinalIgnoreCase) && target.Port == address.Port;
        }

        private void TryExternal(string url)
        {
            Uri target, origin;
            if (Uri.TryCreate(url, UriKind.Absolute, out target) && target.Scheme == Uri.UriSchemeHttps &&
                target.UserInfo.Length == 0 && ServiceAddress.TryParse(target.GetLeftPart(UriPartial.Authority), out origin))
                App.OpenBrowser(this, target, dataDir, false);
        }

        private void NavigateHome()
        {
            if (address == DeviceFiles.Home && deviceFiles == null)
            {
                try { deviceFiles = new DeviceFiles(Path.Combine(App.InstallDir, "device")); }
                catch (Exception error) {
                    MessageBox.Show(this, "Could not open the offline demo. Close any other Inventro window and try again.\n\n"+error.Message, "Inventro");
                    return;
                }
            }
            status.Text = address == DeviceFiles.Home ? "On this device" : address.Host;
            if (external) App.OpenBrowser(this, address, dataDir, true);
            else if (browser.CoreWebView2 != null) browser.CoreWebView2.Navigate(address.AbsoluteUri);
        }

        private void UseExternalWindow()
        {
            external = true;
            browser.Visible = false;
            ClientSize = new Size(660,155);
            Controls.Add(new Label { Text="Inventro is open in a separate app window. Keep this launcher open while using the offline demo.", Dock=DockStyle.Bottom, Height=85, Padding=new Padding(16) });
            NavigateHome();
        }
    }
}
