using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace Inventro.Windows
{
    // Serves only the bundled, read-only web resources on a private loopback endpoint.
    // A stable origin lets WebView2 and the fallback browser retain their demo database.
    internal sealed class DeviceFiles : IDisposable
    {
        private readonly TcpListener listener = new TcpListener(IPAddress.Loopback, 47891);
        private readonly Dictionary<string,string> files = new Dictionary<string,string>(StringComparer.Ordinal);
        private readonly SemaphoreSlim slots = new SemaphoreSlim(12);
        private volatile bool closed;
        internal static readonly Uri Home = new Uri("http://127.0.0.1:47891/#shop");

        internal DeviceFiles(string directory)
        {
            string root = Path.GetFullPath(directory).TrimEnd(Path.DirectorySeparatorChar);
            foreach (string file in Directory.GetFiles(root, "*", SearchOption.AllDirectories))
            {
                string route = file.Substring(root.Length).Replace(Path.DirectorySeparatorChar, '/');
                files.Add(route, file);
            }
            if (!files.ContainsKey("/offline/application.zip") || !files.ContainsKey("/index.html"))
                throw new InvalidDataException("The offline store is missing. Run Inventro Setup again.");
            files.Add("/", files["/index.html"]);
            listener.Server.ExclusiveAddressUse = true;
            listener.Start();
            Task.Run((Action)Accept);
        }

        private void Accept()
        {
            while (!closed)
            {
                TcpClient connection;
                try { connection = listener.AcceptTcpClient(); }
                catch (SocketException) { if (closed) return; continue; }
                catch (ObjectDisposedException) { return; }
                if (!slots.Wait(0)) { connection.Close(); continue; }
                Task.Run(delegate {
                    try { using (connection) Reply(connection); }
                    catch (IOException) { }
                    catch (SocketException) { }
                    finally { slots.Release(); }
                });
            }
        }

        private void Reply(TcpClient connection)
        {
            connection.ReceiveTimeout = 4000;
            connection.SendTimeout = 15000;
            using (NetworkStream stream = connection.GetStream())
            {
                byte[] buffer = new byte[16384];
                int count = 0;
                string head = "";
                while (count < buffer.Length && !head.Contains("\r\n\r\n"))
                {
                    int more = stream.Read(buffer, count, buffer.Length - count);
                    if (more == 0) return;
                    count += more;
                    head = Encoding.ASCII.GetString(buffer, 0, count);
                }
                string[] lines = head.Split(new[] { "\r\n" }, StringSplitOptions.None);
                string[] first = lines[0].Split(' ');
                string file = null;
                bool host = Array.Exists(lines, line => line.Equals("Host: 127.0.0.1:47891", StringComparison.OrdinalIgnoreCase));
                bool ok = head.Contains("\r\n\r\n") && host && first.Length == 3 && (first[0] == "GET" || first[0] == "HEAD")
                    && files.TryGetValue(first[1].Split('?')[0], out file);
                long length = ok ? new FileInfo(file).Length : 0;
                string mime = ok ? Mime(Path.GetExtension(file)) : "text/plain";
                string header = "HTTP/1.1 " + (ok ? "200 OK" : "404 Not Found") + "\r\nContent-Type: " + mime
                    + "\r\nContent-Length: " + length + "\r\nConnection: close\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\n\r\n";
                byte[] bytes = Encoding.ASCII.GetBytes(header);
                stream.Write(bytes, 0, bytes.Length);
                if (ok && first[0] == "GET") using (var input = File.OpenRead(file)) input.CopyTo(stream);
            }
        }

        private static string Mime(string suffix)
        {
            switch (suffix)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js": return "text/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".wasm": return "application/wasm";
                case ".png": return "image/png";
                case ".webp": return "image/webp";
                case ".webmanifest": return "application/manifest+json";
                case ".json": return "application/json";
                case ".txt": return "text/plain; charset=utf-8";
                default: return "application/octet-stream";
            }
        }

        public void Dispose()
        {
            closed = true;
            listener.Stop();
        }
    }
}
