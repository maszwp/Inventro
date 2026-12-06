using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace Inventro.Windows
{
    internal static class ServiceAddress
    {
        private static readonly string[] LocalSuffixes = {
            "localhost", "local", "localdomain", "internal", "intranet", "lan",
            "home", "corp", "home.arpa", "test", "example", "invalid", "onion"
        };

        internal static bool TryParse(string input, out Uri address)
        {
            address = null;
            string value = (input ?? "").Trim();
            if (value.Length == 0 || value.Length > 2048 || value.IndexOfAny(new[] {'\\', '?', '#'}) >= 0)
                return false;
            foreach (char character in value)
                if (Char.IsControl(character) || Char.IsWhiteSpace(character)) return false;
            Uri parsed;
            if (!value.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                !Uri.TryCreate(value, UriKind.Absolute, out parsed) || parsed.Scheme != Uri.UriSchemeHttps ||
                parsed.Port == 0 || parsed.IsLoopback || parsed.UserInfo.Length != 0)
                return false;
            string authority = value.Substring(8).Split('/')[0];
            if (authority.IndexOf('@') >= 0) return false;
            string host = parsed.IdnHost.Trim('[', ']').TrimEnd('.');
            IPAddress ip;
            if (IPAddress.TryParse(host, out ip))
            {
                if (!IsPublic(ip)) return false;
            }
            else
            {
                if (parsed.HostNameType != UriHostNameType.Dns || host.IndexOf('.') <= 0) return false;
                foreach (string suffix in LocalSuffixes)
                    if (host.Equals(suffix, StringComparison.OrdinalIgnoreCase) ||
                        host.EndsWith("." + suffix, StringComparison.OrdinalIgnoreCase)) return false;
            }
            address = parsed;
            return true;
        }

        private static bool IsPublic(IPAddress address)
        {
            if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
            byte[] b = address.GetAddressBytes();
            if (address.AddressFamily == AddressFamily.InterNetworkV6)
            {
                if ((b[0] & 0xe0) != 0x20 || address.ScopeId != 0) return false;
                // IPv6 documentation, benchmarking and transition-only address ranges.
                return !(b[0] == 0x20 && b[1] == 0x01 &&
                    ((b[2] == 0x0d && b[3] == 0xb8) || (b[2] == 0 && b[3] == 2))) &&
                    !(b[0] == 0x3f && b[1] == 0xff && (b[2] & 0xf0) == 0) &&
                    !(b[0] == 0x20 && b[1] == 0x02);
            }
            return !(b[0] == 0 || b[0] == 10 || b[0] == 127 || b[0] >= 224 ||
                (b[0] == 100 && (b[1] & 0xc0) == 64) ||
                (b[0] == 169 && b[1] == 254) || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) ||
                (b[0] == 192 && (b[1] == 168 || (b[1] == 0 && (b[2] == 0 || b[2] == 2)) ||
                    (b[1] == 88 && b[2] == 99))) ||
                (b[0] == 198 && (b[1] == 18 || b[1] == 19 || (b[1] == 51 && b[2] == 100))) ||
                (b[0] == 203 && b[1] == 0 && b[2] == 113));
        }

        internal static Uri Read(string file)
        {
            Uri address;
            var info = new FileInfo(file);
            if (!info.Exists || info.Length > 8192) return null;
            return TryParse(File.ReadAllText(file), out address) ? address : null;
        }

        internal static void Save(string file, Uri address)
        {
            var dir = Path.GetDirectoryName(file);
            Directory.CreateDirectory(dir);
            string pending = Path.Combine(dir, Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                File.WriteAllText(pending, address.AbsoluteUri, new UTF8Encoding(false));
                try { File.Move(pending, file); }
                catch (IOException)
                {
                    if (!File.Exists(file)) throw;
                    File.Replace(pending, file, null);
                }
            }
            finally { if (File.Exists(pending)) File.Delete(pending); }
        }
    }
}
