// Entrega os comandos prontos (ESC/POS) à fila da impressora no Windows e acompanha até sair.
using System;
using System.Collections.Generic;
using System.Drawing.Printing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;

namespace OxeImpressao
{
    sealed class Recusa : Exception { public Recusa(string m) : base(m) { } }

    static class Impressora
    {
        static readonly Dictionary<string, object> travas = new Dictionary<string, object>();

        public static void Imprimir(string nome, string titulo, byte[] dados)
        {
            if (!PrinterSettings.InstalledPrinters.Cast<string>().Contains(nome)) throw new Recusa("A impressora \"" + nome + "\" não está instalada neste computador.");
            object trava;
            lock (travas) if (!travas.TryGetValue(nome, out trava)) travas[nome] = trava = new object();
            lock (trava) // um papel de cada vez em cada impressora
            {
                IntPtr h;
                if (!OpenPrinter(nome, out h, IntPtr.Zero)) throw Erro("abrir a impressora");
                try
                {
                    var doc = new DocInfo { nome = titulo, tipo = "RAW" };
                    int id = StartDocPrinter(h, 1, doc);
                    if (id == 0) throw Erro("começar a impressão");
                    bool pagina = StartPagePrinter(h);
                    int escritos = 0;
                    bool ok = pagina && WritePrinter(h, dados, dados.Length, out escritos) && escritos == dados.Length;
                    if (pagina) EndPagePrinter(h);
                    EndDocPrinter(h);
                    if (!ok) { SetJob(h, id, 0, IntPtr.Zero, 5); throw new Recusa("A impressora não aceitou o papel."); }
                    Acompanhar(h, id);
                }
                finally { ClosePrinter(h); }
            }
        }

        /// <summary>
        /// Some da fila: saiu. Parado com problema: tira da fila e avisa, para não sair sozinho depois, junto com o que
        /// a loja mandar imprimir de novo.
        /// </summary>
        static void Acompanhar(IntPtr h, int id)
        {
            for (int i = 0; i < 60; i++) // até 15 s
            {
                Thread.Sleep(250);
                int st;
                if (!StatusDoTrabalho(h, id, out st)) return;
                if ((st & (0x80 | 0x1000)) != 0) return; // impresso
                if (i < 12) continue; // USB pode demorar a acordar
                string p = (st & 0x40) != 0 ? "sem papel" : (st & 0x20) != 0 ? "desligada ou sem conexão" : (st & (0x2 | 0x200 | 0x400)) != 0 ? "com problema" : null;
                if (p != null) Desistir(h, id, "A impressora está " + p + ".");
            }
            Desistir(h, id, "A impressora não respondeu.");
        }
        static void Desistir(IntPtr h, int id, string motivo)
        {
            bool tirou = SetJob(h, id, 0, IntPtr.Zero, 5);
            throw new Recusa(motivo + (tirou ? "" : " O papel ficou na fila do Windows e pode sair depois."));
        }

        static bool StatusDoTrabalho(IntPtr h, int id, out int status)
        {
            status = 0;
            int tam;
            GetJob(h, id, 1, IntPtr.Zero, 0, out tam);
            if (tam <= 0) return false;
            var m = Marshal.AllocHGlobal(tam);
            try
            {
                if (!GetJob(h, id, 1, m, tam, out tam)) return false;
                status = ((JobInfo)Marshal.PtrToStructure(m, typeof(JobInfo))).status;
                return true;
            }
            finally { Marshal.FreeHGlobal(m); }
        }
        static Exception Erro(string oque) { return new Recusa("Não foi possível " + oque + " (erro " + Marshal.GetLastWin32Error() + " do Windows)."); }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        sealed class DocInfo { public string nome; public string arquivo; public string tipo; }
        [StructLayout(LayoutKind.Sequential)]
        struct JobInfo { public int id; public IntPtr impressora, maquina, usuario, documento, tipo, textoStatus; public int status, prioridade, posicao, paginas, impressas; public long quando1, quando2; }

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "OpenPrinterW")] static extern bool OpenPrinter(string nome, out IntPtr h, IntPtr padrao);
        [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "StartDocPrinterW")] static extern int StartDocPrinter(IntPtr h, int nivel, [In] DocInfo doc);
        [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
        [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
        [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
        [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] dados, int n, out int escritos);
        [DllImport("winspool.drv", SetLastError = true, EntryPoint = "GetJobW")] static extern bool GetJob(IntPtr h, int id, int nivel, IntPtr m, int tam, out int precisa);
        [DllImport("winspool.drv", SetLastError = true, EntryPoint = "SetJobW")] static extern bool SetJob(IntPtr h, int id, int nivel, IntPtr m, int comando);
    }
}
