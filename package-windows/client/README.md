# Legacy WebView2 client (version 1)

The current offline Windows installer is built by `../offline/build.py` and written to `release/Inventro-Setup.exe` in the project root. It bundles Chromium, the native Python API and SQLite. The instructions below describe the earlier WebView2 client.

The Windows app includes a working store demo with synthetic products and accounts. Its SQLite database persists in the app browser's local storage. The online store uses the administrator's HTTPS endpoint and the shared server database.

## Set up the app

1. Run the Windows installer and open **Inventro**.
2. A new installation opens **Offline demo**. Browse products, sign in with the prefilled demo login and place a simulated order. The launcher serves its embedded files on loopback. Keep the launcher open during the presentation.
3. Use **Service address** to select a live store or **Offline demo** to return to the device data. A previously configured installation retains its saved store. The **Inventro Settings** shortcut also sets the live endpoint.

The service address must have a public hostname or a public IP address. Enter a clean website address without a password, query string or fragment. Windows validates the server’s TLS certificate when the app connects. The store administrator can provide a UTF-8 file named `service-url.txt` beside `Inventro.exe` to set the initial address for a deployment. Each user’s saved address takes priority.

The app runs as the current Windows user. It stores the chosen endpoint in `%LOCALAPPDATA%\InventroClient\service-url.txt`. WebView2 keeps its session data in the sibling `WebView2` directory. When the client falls back to an Edge app window, that window uses its own `Edge` profile in the same directory.

Use Windows 10 or 11 with .NET Framework 4.8 and a current browser engine. With a missing or outdated WebView2 runtime, Inventro tries a standalone Edge or Chrome window and then the default browser. The demo needs no domain, server installation or internet connection. Live store transactions require access to the configured endpoint.

## Build and verify

The full offline-capable installer is built from the project root using `deployment/Build-Distribution.ps1`. To compile and test the native client alone, run the following commands from this directory.

```powershell
.\Build.ps1
.\Test.ps1
```

The build uses the Windows .NET Framework C# compiler, `Inventro.ico` and Microsoft’s WebView2 SDK 1.0.2903.40. It checks the NuGet archive against the pinned SHA-256. For an offline build, pass an existing copy with `.\Build.ps1 -SdkPackage <path>`. The installer packages the entire `payload` directory, including the managed DLLs, the architecture-specific loaders and the Microsoft notices.

`Test.ps1` runs the packaged executable against valid and invalid URL cases and checks configuration persistence in a temporary directory. To validate a proposed address individually, use `Inventro.exe --validate-url <URL>` and wait for its process exit code. The result is 0 for an accepted address or 2 for an invalid address. Validation runs offline and leaves the user profile untouched.
