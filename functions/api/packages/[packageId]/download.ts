import firebaseConfig from '../../../../firebase-applet-config.json';
import {
  checkUserDownloadPermission,
  verifyFirebaseIdToken,
} from '../../../../shared/firebaseAuthVerify.ts';

interface CloudflarePagesContext {
  request: Request;
}

export async function onRequestGet(context: CloudflarePagesContext): Promise<Response> {
  try {
    const authHeader = context.request.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return new Response(
        JSON.stringify({ error: 'Vui lòng đăng nhập bằng tài khoản Gmail để tải gói cài đặt.' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const idToken = authHeader.slice(7).trim();
    const user = await verifyFirebaseIdToken(idToken, firebaseConfig.projectId);
    const perm = await checkUserDownloadPermission({
      idToken,
      user,
      projectId: firebaseConfig.projectId,
      firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
    });

    if (!perm.allowed) {
      return new Response(
        JSON.stringify({
          error:
            perm.reason ||
            'Chỉ những tài khoản Gmail được Superadmin cấp phép mới được tải gói cài đặt.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        error:
          'Cloudflare không lưu tệp tạm trên ổ đĩa cục bộ; vui lòng mở lại dự án từ phiên làm việc hoặc chạy clone lại để tải gói .zip.',
      }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Xác thực thất bại.';
    return new Response(JSON.stringify({ error: msg }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
