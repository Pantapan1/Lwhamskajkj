using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;

namespace RenPocketLauncher {
    class Program {
        static string GetMime(string path) {
            switch (Path.GetExtension(path).ToLowerInvariant()) {
                case ".html": return "text/html; charset=utf-8";
                case ".js": return "application/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".png": return "image/png";
                case ".jpg":
                case ".jpeg": return "image/jpeg";
                case ".webp": return "image/webp";
                case ".mp3": return "audio/mpeg";
                case ".ogg": return "audio/ogg";
                case ".wav": return "audio/wav";
                case ".mp4": return "video/mp4";
                case ".webm": return "video/webm";
                case ".ttf": return "font/ttf";
                case ".otf": return "font/otf";
                case ".woff2": return "font/woff2";
                default: return "application/octet-stream";
            }
        }

        static int FindFreePort() {
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return port;
        }

        [STAThread]
        static void Main() {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string gameDir = Path.Combine(baseDir, "game");
            if (!Directory.Exists(gameDir)) gameDir = baseDir;

            int port = FindFreePort();
            string prefix = "http://127.0.0.1:" + port + "/";
            var server = new HttpListener();
            server.Prefixes.Add(prefix);
            server.Start();

            var worker = new Thread(() => {
                while (server.IsListening) {
                    try {
                        var ctx = server.GetContext();
                        string rel = ctx.Request.Url.AbsolutePath.TrimStart('/');
                        if (string.IsNullOrEmpty(rel)) rel = "player.html";
                        string full = Path.GetFullPath(Path.Combine(gameDir, rel));
                        if (!full.StartsWith(Path.GetFullPath(gameDir)) || !File.Exists(full)) {
                            ctx.Response.StatusCode = 404;
                            ctx.Response.Close();
                            continue;
                        }
                        byte[] data = File.ReadAllBytes(full);
                        ctx.Response.ContentType = GetMime(full);
                        ctx.Response.ContentLength64 = data.Length;
                        ctx.Response.OutputStream.Write(data, 0, data.Length);
                        ctx.Response.Close();
                    } catch { break; }
                }
            });
            worker.IsBackground = true;
            worker.Start();

            string url = prefix + "player.html";
            string[] candidates = new[] {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe")
            };
            Process launched = null;
            foreach (var exe in candidates) {
                if (File.Exists(exe)) {
                    launched = Process.Start(new ProcessStartInfo(exe, "--app=" + url + " --window-size=1280,720") { UseShellExecute = false });
                    break;
                }
            }
            if (launched == null) Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            Thread.Sleep(500);
            if (launched != null) launched.WaitForExit();
            else Console.ReadLine();
            server.Stop();
        }
    }
}
