// Oxe Impressão: recebe do painel o que imprimir e entrega para a impressora escolhida, sem abrir janela.
// De propósito, é só isto: não se copia, não grava outros programas no disco, não baixa nada e não chama o Prompt.
// O desenho do papel vem pronto do site, então mudar o papel não pede versão nova aqui.
using System;
using System.Drawing;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Oxe Impressão")]
[assembly: AssemblyDescription("Imprime os pedidos da Oxe Delivery na impressora escolhida")]
[assembly: AssemblyProduct("Oxe Impressão")]
[assembly: AssemblyCompany("Oxe Delivery")]
[assembly: AssemblyVersion(OxeImpressao.Programa.Versao + ".0")]
[assembly: AssemblyFileVersion(OxeImpressao.Programa.Versao + ".0")]

namespace OxeImpressao
{
    static class Programa
    {
        public const string Versao = "1.0.0";
        public const string Nome = "Oxe Impressão";
        const string ChaveInicio = @"Software\Microsoft\Windows\CurrentVersion\Run";
        const string ValorInicio = "OxeImpressao";
        const string ChaveOxe = @"Software\Oxe Impressao";
        /// <summary>--dev: aceita também o painel aberto em localhost</summary>
        public static bool Dev;

        [STAThread]
        static int Main(string[] args)
        {
            Dev = Array.IndexOf(args, "--dev") >= 0;
            Application.EnableVisualStyles();
            bool primeiro;
            using (var trava = new Mutex(true, "OxeImpressao", out primeiro))
            {
                if (!primeiro)
                {
                    MessageBox.Show("O programa já está aberto, perto do relógio.", Nome);
                    return 0;
                }
                try { PrimeiraVez(); using (var app = new Bandeja()) Application.Run(app); return 0; }
                catch (Exception e)
                {
                    MessageBox.Show("Não foi possível iniciar.\n\n" + e.Message, Nome, MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return 1;
                }
            }
        }

        /// <summary>Uma pergunta só, na primeira vez. Se o arquivo mudou de pasta, acerta o endereço de quem já disse sim</summary>
        static void PrimeiraVez()
        {
            if (Dev) return;
            using (var k = Registry.CurrentUser.CreateSubKey(ChaveOxe))
            {
                var antes = k.GetValue("IniciarComWindows");
                bool sim = antes != null ? "1".Equals(antes)
                    : MessageBox.Show("Abrir junto com o Windows?\n\nAssim os pedidos saem na impressora todos os dias, sem você precisar abrir este programa.\n\nNão apague nem mude de pasta o arquivo Oxe-Impressao.", Nome, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes;
                if (antes == null || (sim && !IniciaComWindows())) IniciarComWindows(sim);
            }
        }

        static string Comando { get { return "\"" + Assembly.GetExecutingAssembly().Location + "\""; } }
        public static bool IniciaComWindows()
        {
            using (var k = Registry.CurrentUser.OpenSubKey(ChaveInicio)) return k != null && Comando.Equals(k.GetValue(ValorInicio));
        }
        /// <summary>Só quando a pessoa diz sim na primeira vez ou marca no menu</summary>
        public static void IniciarComWindows(bool sim)
        {
            using (var k = Registry.CurrentUser.CreateSubKey(ChaveInicio))
            {
                if (sim) k.SetValue(ValorInicio, Comando); else k.DeleteValue(ValorInicio, false);
            }
            using (var k = Registry.CurrentUser.CreateSubKey(ChaveOxe)) k.SetValue("IniciarComWindows", sim ? "1" : "0");
        }
    }

    /// <summary>Ícone perto do relógio</summary>
    sealed class Bandeja : ApplicationContext
    {
        readonly NotifyIcon icone;
        readonly Servidor servidor = new Servidor();

        public Bandeja()
        {
            servidor.Iniciar();
            var menu = new ContextMenuStrip();
            menu.Items.Add(new ToolStripMenuItem(Programa.Nome + " " + Programa.Versao) { Enabled = false });
            var inicio = new ToolStripMenuItem("Iniciar com o Windows");
            inicio.Click += (s, e) =>
            {
                try { Programa.IniciarComWindows(!inicio.Checked); }
                catch (Exception x) { MessageBox.Show("Não foi possível mudar.\n\n" + x.Message, Programa.Nome); }
            };
            menu.Opening += (s, e) => inicio.Checked = Programa.IniciaComWindows();
            menu.Items.Add(inicio);
            menu.Items.Add("Fechar", null, (s, e) => ExitThread());
            icone = new NotifyIcon { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location), Text = Programa.Nome, ContextMenuStrip = menu, Visible = true };
            icone.ShowBalloonTip(5000, Programa.Nome, "Aberto. Volte ao painel e escolha as impressoras.", ToolTipIcon.Info);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) { servidor.Parar(); icone.Visible = false; icone.Dispose(); }
            base.Dispose(disposing);
        }
    }
}
