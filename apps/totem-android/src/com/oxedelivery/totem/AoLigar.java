package com.oxedelivery.totem;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Ligou o aparelho: abre o totem sozinho. */
public class AoLigar extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String a = i.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(a) && !"android.intent.action.QUICKBOOT_POWERON".equals(a)) return;
        try {
            c.startActivity(new Intent(c, TotemActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (RuntimeException e) {
            // o sistema não deixou: o totem continua abrindo pelo ícone
        }
    }
}
