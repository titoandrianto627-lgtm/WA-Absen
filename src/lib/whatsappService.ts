import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  WaDeliveryStatus,
  WaEventType,
  WaMode,
  WhatsAppServerStatus,
} from '../types';
import { maskPhoneNumber } from './utils';

export async function fetchWhatsAppServerStatus(): Promise<WhatsAppServerStatus> {
  const user = auth.currentUser;
  if (!user) {
    return {
      configured: false,
      provider: 'belum_diatur',
      hasToken: false,
      hasPhoneNumberId: false,
      hasValidApiUrl: false,
      note: 'Silakan masuk terlebih dahulu.',
    };
  }
  let token = await user.getIdToken();
  let res = await fetch('/api/whatsapp/status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    token = await user.getIdToken(true);
    res = await fetch('/api/whatsapp/status', {
      headers: { Authorization: `Bearer ${token}` },
    });
  }
  if (!res.ok) {
    if (res.status === 404) {
      throw new Error(
        'HTTP 404: Server backend WhatsApp (/api/whatsapp/status) tidak aktif di alamat ini. Gunakan tautan pratinjau AI Studio (ais-dev-...) atau server Node.js yang menjalankan server.ts.'
      );
    }
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: string };
      detail = errJson.error || '';
    } catch {
      detail = '';
    }
    throw new Error(detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}: Gagal memeriksa status gateway server.`);
  }
  const data = (await res.json()) as WhatsAppServerStatus & { ok: boolean };
  return {
    configured: Boolean(data.configured),
    provider: data.provider || 'belum_diatur',
    hasToken: Boolean(data.hasToken),
    hasPhoneNumberId: Boolean(data.hasPhoneNumberId),
    hasValidApiUrl: Boolean(data.hasValidApiUrl),
    note: data.note || '',
  };
}

export async function sendAndLogWhatsApp(params: {
  dateKey: string;
  nis: string;
  studentName: string;
  className: string;
  eventType: WaEventType;
  phone: string;
  message: string;
  mode: WaMode;
  isAdmin: boolean;
}): Promise<{ deliveryStatus: WaDeliveryStatus; errorMessage?: string; provider: string }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Pengguna belum terautentikasi.');
  }

  let deliveryStatus: WaDeliveryStatus = 'menunggu';
  let provider = 'antrean';
  let errorMessage = '';
  let recipientLabel = params.isAdmin ? maskPhoneNumber(params.phone) : 'Tersimpan di Admin';

  if (params.mode === 'nonaktif') {
    return { deliveryStatus: 'simulasi', provider: 'nonaktif' };
  }

  if (!params.isAdmin) {
    // Petugas Piket cannot access parent PII; queue log safely for admin/gateway processing
    deliveryStatus = 'menunggu';
    provider = 'antrean_piket';
    recipientLabel = 'Tersimpan di Admin';
  } else if (!params.phone.trim()) {
    deliveryStatus = 'gagal';
    provider = 'validasi';
    errorMessage = 'Nomor WhatsApp orang tua belum diisi.';
  } else if (params.mode === 'simulasi') {
    deliveryStatus = 'simulasi';
    provider = 'simulasi_lokal';
  } else {
    try {
      let token = await user.getIdToken();
      let res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          phone: params.phone,
          message: params.message,
          mode: params.mode,
        }),
      });
      if (res.status === 401) {
        token = await user.getIdToken(true);
        res = await fetch('/api/whatsapp/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            phone: params.phone,
            message: params.message,
            mode: params.mode,
          }),
        });
      }
      const json = (await res.json()) as {
        ok?: boolean;
        deliveryStatus?: WaDeliveryStatus;
        provider?: string;
        error?: string;
        errorMessage?: string;
      };
      deliveryStatus = json.deliveryStatus || (res.ok ? 'terkirim' : 'gagal');
      provider = json.provider || 'gateway';
      errorMessage = json.errorMessage || json.error || '';
    } catch (err) {
      deliveryStatus = 'gagal';
      provider = 'gateway';
      errorMessage = err instanceof Error ? err.message.slice(0, 200) : 'Kesalahan jaringan.';
    }
  }

  try {
    const payload: Record<string, unknown> = {
      dateKey: params.dateKey,
      nis: params.nis,
      studentName: params.studentName,
      className: params.className,
      eventType: params.eventType,
      recipientLabel,
      messagePreview: params.message.slice(0, 1000),
      deliveryStatus,
      provider: provider.slice(0, 40),
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
    };
    if (errorMessage) {
      payload.errorMessage = errorMessage.slice(0, 300);
    }
    await addDoc(collection(db, 'whatsappLogs'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'whatsappLogs');
  }

  return { deliveryStatus, errorMessage: errorMessage || undefined, provider };
}

export async function dispatchQueuedWhatsAppLog(params: {
  logId: string;
  phone: string;
  message: string;
  mode: WaMode;
}): Promise<{ deliveryStatus: WaDeliveryStatus; errorMessage?: string; provider: string; recipientLabel: string }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Pengguna belum terautentikasi.');
  }

  let deliveryStatus: WaDeliveryStatus = 'gagal';
  let provider = 'gateway';
  let errorMessage = '';
  const recipientLabel = maskPhoneNumber(params.phone);

  if (params.mode === 'nonaktif') {
    return {
      deliveryStatus: 'menunggu',
      provider: 'nonaktif',
      errorMessage: 'Mode pengiriman WhatsApp sedang Nonaktif. Ubah ke Aktif via Gateway Server terlebih dahulu.',
      recipientLabel,
    };
  }

  if (!params.phone.trim()) {
    deliveryStatus = 'gagal';
    provider = 'validasi';
    errorMessage = 'Nomor WhatsApp orang tua belum diisi pada Database Siswa / Nomor Orang Tua.';
  } else if (params.mode === 'simulasi') {
    deliveryStatus = 'simulasi';
    provider = 'simulasi_lokal';
  } else {
    try {
      let token = await user.getIdToken();
      let res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          phone: params.phone,
          message: params.message,
          mode: params.mode,
        }),
      });
      if (res.status === 401) {
        token = await user.getIdToken(true);
        res = await fetch('/api/whatsapp/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            phone: params.phone,
            message: params.message,
            mode: params.mode,
          }),
        });
      }
      if (res.status === 404) {
        deliveryStatus = 'gagal';
        provider = 'gateway';
        errorMessage = 'HTTP 404: Endpoint server WhatsApp tidak aktif di alamat ini. Gunakan tautan ais-dev-...';
      } else {
        const json = (await res.json()) as {
          ok?: boolean;
          deliveryStatus?: WaDeliveryStatus;
          provider?: string;
          error?: string;
          errorMessage?: string;
        };
        deliveryStatus = json.deliveryStatus || (res.ok ? 'terkirim' : 'gagal');
        provider = json.provider || 'gateway';
        errorMessage = json.errorMessage || json.error || '';
      }
    } catch (err) {
      deliveryStatus = 'gagal';
      provider = 'gateway';
      errorMessage = err instanceof Error ? err.message.slice(0, 200) : 'Kesalahan jaringan.';
    }
  }

  try {
    await updateDoc(doc(db, 'whatsappLogs', params.logId), {
      deliveryStatus,
      provider: provider.slice(0, 40),
      recipientLabel: recipientLabel.slice(0, 60),
      errorMessage: errorMessage.slice(0, 300),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `whatsappLogs/${params.logId}`);
  }

  return { deliveryStatus, errorMessage: errorMessage || undefined, provider, recipientLabel };
}
