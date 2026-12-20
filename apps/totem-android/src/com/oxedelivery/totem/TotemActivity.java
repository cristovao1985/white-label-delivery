package com.oxedelivery.totem;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Abre o totem do site em tela cheia. O conteúdo vem todo do site: mudança no totem não pede APK novo.
 * Sem internet, avisa e tenta de novo sozinho.
 */
public class TotemActivity extends Activity {
    private static final int TENTAR_MS = 8000;
    /** abaixo disto o visual do site não carrega (camadas de CSS). De 99 a 110, o globals.css do site tem alternativas */
    private static final int WEBVIEW_MINIMO = 99;

    private final Handler relogio = new Handler(Looper.getMainLooper());
    private final Runnable abrir = new Runnable() {
        @Override
        public void run() {
            falhou = false;
            web.loadUrl(url);
        }
    };
    private FrameLayout tela;
    private WebView web;
    private TextView aviso;
    private String url;
    private boolean falhou;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        try {
            url = getPackageManager().getApplicationInfo(getPackageName(), PackageManager.GET_META_DATA).metaData.getString("url");
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
        tela = new FrameLayout(this);
        tela.setBackgroundColor(Color.rgb(17, 17, 17));
        aviso = new TextView(this);
        aviso.setTextColor(Color.WHITE);
        aviso.setBackgroundColor(Color.rgb(17, 17, 17));
        aviso.setTextSize(26);
        aviso.setGravity(Gravity.CENTER);
        aviso.setPadding(60, 60, 60, 60);
        setContentView(tela);
        criarWeb();
        avisar("Abrindo o totem…");
        abrir.run();
        oferecerAbrirAoLigar();
    }

    private void criarWeb() {
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(17, 17, 17));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // guarda a ligação deste aparelho com a loja
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setTextZoom(100); // fonte grande do aparelho não quebra o totem
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " OxeTotem/1");
        web.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) {
                return true; // sem menu de copiar/compartilhar
            }
        });
        web.setWebViewClient(new Cliente());
        tela.removeAllViews();
        ViewGroup.LayoutParams cheio = new ViewGroup.LayoutParams(-1, -1);
        tela.addView(web, cheio);
        tela.addView(aviso, cheio);
    }

    private void avisar(String texto) {
        aviso.setText(texto);
        aviso.setVisibility(View.VISIBLE);
    }

    private void tentarDeNovo() {
        falhou = true;
        avisar("Sem conexão com o totem.\n\nConfira a internet deste aparelho.\nTentando de novo sozinho…");
        relogio.removeCallbacks(abrir);
        relogio.postDelayed(abrir, TENTAR_MS);
    }

    private class Cliente extends WebViewClient {
        /** o cliente não sai do totem: só abre páginas do próprio totem */
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (!r.isForMainFrame()) return false;
            Uri para = r.getUrl(), casa = Uri.parse(url);
            String p = para.getPath();
            boolean mesmo = String.valueOf(casa.getScheme()).equals(para.getScheme()) && String.valueOf(casa.getAuthority()).equals(para.getAuthority());
            return !(mesmo && p != null && (p.equals("/totem") || p.startsWith("/totem/") || p.equals("/monitor")));
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) tentarDeNovo();
        }

        @Override
        public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
            if (r.isForMainFrame() && e.getStatusCode() >= 400) tentarDeNovo();
        }

        @Override
        public void onPageStarted(WebView v, String u, Bitmap icone) {
            relogio.removeCallbacks(abrir);
        }

        @Override
        public void onPageFinished(WebView v, String u) {
            // sem internet, o site já visitado mostra a página guardada no aparelho (offline.html), sem dar erro
            if (!falhou && "Sem conexão".equals(v.getTitle())) tentarDeNovo();
            if (falhou) {
                relogio.removeCallbacks(abrir);
                relogio.postDelayed(abrir, TENTAR_MS);
                return;
            }
            Matcher m = Pattern.compile("Chrome/(\\d+)").matcher(v.getSettings().getUserAgentString());
            int versao = m.find() ? Integer.parseInt(m.group(1)) : 0;
            if (versao < WEBVIEW_MINIMO)
                avisar("Este aparelho está com o navegador interno antigo (versão " + versao + ").\n\nAtualize o \"Android System WebView\" na Play Store e abra o totem de novo.");
            else aviso.setVisibility(View.GONE);
        }

        /** aparelho com pouca memória derruba a página: cria outra em vez de fechar o aplicativo */
        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            tela.removeAllViews();
            v.destroy();
            criarWeb();
            avisar("Abrindo o totem…");
            relogio.removeCallbacks(abrir);
            relogio.postDelayed(abrir, 1500);
            return true;
        }
    }

    /** Android 10+ pede uma permissão para abrir sozinho ao ligar. Pergunta uma vez só. */
    private void oferecerAbrirAoLigar() {
        if (Build.VERSION.SDK_INT < 29 || Settings.canDrawOverlays(this)) return;
        final SharedPreferences p = getPreferences(MODE_PRIVATE);
        if (p.getBoolean("perguntou", false)) return;
        p.edit().putBoolean("perguntou", true).apply();
        new AlertDialog.Builder(this)
                .setTitle("Abrir o totem quando o aparelho ligar?")
                .setMessage("Na próxima tela, escolha Oxe Totem e permita \"Aparecer sobre outros apps\".")
                .setPositiveButton("Permitir", (d, w) -> {
                    try {
                        startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())));
                    } catch (RuntimeException e) {
                        avisarSemTela();
                    }
                })
                .setNegativeButton("Agora não", null)
                .show();
    }

    private void avisarSemTela() {
        new AlertDialog.Builder(this).setMessage("Este aparelho não tem essa opção. Abra o totem pelo ícone.").setPositiveButton("Entendi", null).show();
    }

    @Override
    public void onWindowFocusChanged(boolean foco) {
        super.onWindowFocusChanged(foco);
        if (foco)
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    /** o botão voltar não tira o cliente do totem (para sair: botão Início do aparelho) */
    @Override
    public boolean onKeyDown(int tecla, KeyEvent e) {
        return tecla == KeyEvent.KEYCODE_BACK || super.onKeyDown(tecla, e);
    }

    @Override
    public void onBackPressed() {}

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        relogio.removeCallbacksAndMessages(null);
        web.destroy();
        super.onDestroy();
    }
}
