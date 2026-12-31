// Servidor mínimo, só neste computador (127.0.0.1): quem pede precisa ser o painel da Oxe.
using System;
using System.Collections.Generic;
using System.Drawing.Printing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace OxeImpressao
{
    public sealed class Trabalho { public string impressora, titulo, dados; }

    sealed class Servidor
    {
        public const int Porta = 47812;
        const int MaximoDoCorpo = 8 * 1024 * 1024;
        static readonly string[] Origens = { "https://oxedelivery.com", "https://www.oxedelivery.com" };
        static readonly string[] OrigensDev = { "http://localhost:3000" };

        TcpListener ouvinte;

        public void Iniciar()
        {
            ouvinte = new TcpListener(IPAddress.Loopback, Porta) { ExclusiveAddressUse = true };
            try { ouvinte.Start(); }
            catch (SocketException) { throw new InvalidOperationException("Outro programa está usando a porta " + Porta + ". Se outro usuário do Windows estiver com o Oxe Impressão aberto, feche lá primeiro."); }
            new Thread(Aceitar) { IsBackground = true, Name = "servidor" }.Start();
        }
        public void Parar() { try { ouvinte.Stop(); } catch { } }

        void Aceitar()
        {
            while (true)
            {
                TcpClient c;
                try { c = ouvinte.AcceptTcpClient(); }
                catch (SocketException) { return; }
                catch (ObjectDisposedException) { return; }
                catch (InvalidOperationException) { return; }
                ThreadPool.QueueUserWorkItem(_ => { using (c) { try { Atender(c); } catch (IOException) { } catch (Exception) { } } });
            }
        }

        void Atender(TcpClient c)
        {
            c.ReceiveTimeout = 15000; c.SendTimeout = 15000;
            var s = c.GetStream();
            var cab = new MemoryStream();
            // Cabeçalho até a linha em branco
            int b, fim = 0;
            while (fim < 4)
            {
                b = s.ReadByte();
                if (b < 0) return;
                cab.WriteByte((byte)b);
                fim = (b == '\r' && (fim == 0 || fim == 2)) || (b == '\n' && (fim == 1 || fim == 3)) ? fim + 1 : (b == '\r' ? 1 : 0);
                if (cab.Length > 32768) { Responder(s, 431, null, null); return; }
            }
            var linhas = Encoding.ASCII.GetString(cab.ToArray()).Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
            var pedido = linhas[0].Split(' ');
            if (pedido.Length < 3) { Responder(s, 400, null, null); return; }
            string metodo = pedido[0], caminho = pedido[1];
            var h = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var l in linhas.Skip(1)) { int p = l.IndexOf(':'); if (p > 0) h[l.Substring(0, p).Trim()] = l.Substring(p + 1).Trim(); }

            // Um site com nome próprio apontando para este computador não passa daqui
            string host; h.TryGetValue("Host", out host);
            if (host != "127.0.0.1:" + Porta) { Responder(s, 403, null, null); return; }

            string origem; h.TryGetValue("Origin", out origem);
            if (origem == null || !(Origens.Contains(origem) || (Programa.Dev && OrigensDev.Contains(origem)))) { Responder(s, 403, null, null); return; }
            if (metodo == "OPTIONS") { Responder(s, 204, origem, null); return; }
            if (metodo == "GET" && caminho == "/estado") { Json(s, 200, origem, Estado()); return; }
            if (metodo == "POST" && caminho == "/imprimir")
            {
                string tipo; h.TryGetValue("Content-Type", out tipo);
                string tam; int n;
                if (tipo == null || !tipo.StartsWith("application/json") || !h.TryGetValue("Content-Length", out tam) || !int.TryParse(tam, out n) || n <= 0) { Json(s, 400, origem, Falha("Pedido inválido.")); return; }
                if (n > MaximoDoCorpo) { Json(s, 413, origem, Falha("O documento é grande demais.")); return; }
                var corpo = new byte[n];
                for (int lido = 0; lido < n;) { int q = s.Read(corpo, lido, n - lido); if (q <= 0) return; lido += q; }
                Trabalho t; byte[] dados;
                try
                {
                    t = new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Deserialize<Trabalho>(Encoding.UTF8.GetString(corpo));
                    dados = Convert.FromBase64String(t.dados);
                    if (string.IsNullOrEmpty(t.impressora) || dados.Length == 0) throw new FormatException();
                }
                catch (Exception) { Json(s, 400, origem, Falha("Pedido inválido.")); return; }
                try
                {
                    Impressora.Imprimir(t.impressora, string.IsNullOrEmpty(t.titulo) ? "Oxe Delivery" : t.titulo, dados);
                    Json(s, 200, origem, new Dictionary<string, object> { { "ok", true } });
                }
                catch (Exception e) { Json(s, 500, origem, Falha(e is Recusa ? e.Message : "Não foi possível imprimir: " + e.Message)); }
                return;
            }
            Responder(s, 404, origem, null);
        }

        Dictionary<string, object> Estado()
        {
            var padrao = new PrinterSettings().PrinterName;
            var lista = PrinterSettings.InstalledPrinters.Cast<string>().OrderBy(x => x, StringComparer.CurrentCultureIgnoreCase).Select(x => new Dictionary<string, object> { { "nome", x }, { "padrao", x == padrao } }).ToList();
            return new Dictionary<string, object> { { "programa", "oxe-impressao" }, { "versao", Programa.Versao }, { "impressoras", lista } };
        }
        static Dictionary<string, object> Falha(string m) { return new Dictionary<string, object> { { "ok", false }, { "erro", m } }; }

        static void Json(Stream s, int codigo, string origem, object o) { Responder(s, codigo, origem, Encoding.UTF8.GetBytes(new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(o)), "application/json; charset=utf-8"); }
        static void Responder(Stream s, int codigo, string origem, byte[] corpo, string tipo = "text/plain")
        {
            var t = new StringBuilder("HTTP/1.1 " + codigo + " " + (codigo < 300 ? "OK" : "Erro") + "\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nVary: Origin\r\n");
            if (origem != null) t.Append("Access-Control-Allow-Origin: " + origem + "\r\nAccess-Control-Allow-Methods: GET, POST\r\nAccess-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Max-Age: 600\r\n");
            if (corpo != null) t.Append("Content-Type: " + tipo + "\r\n");
            t.Append("Content-Length: " + (corpo == null ? 0 : corpo.Length) + "\r\n\r\n");
            var cab = Encoding.ASCII.GetBytes(t.ToString());
            s.Write(cab, 0, cab.Length);
            if (corpo != null) s.Write(corpo, 0, corpo.Length);
            s.Flush();
        }
    }
}
