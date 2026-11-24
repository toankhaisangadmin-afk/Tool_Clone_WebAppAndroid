import firebaseConfig from '../../../firebase-applet-config.json';
import {
  checkUserDownloadPermission,
  verifyFirebaseIdToken,
} from '../../../shared/firebaseAuthVerify.ts';

interface CloudflarePagesContext {
  request: Request;
}

export async function onRequestPost(context: CloudflarePagesContext): Promise<Response> {
  try {
    const authHeader = context.request.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return new Response(
        JSON.stringify({ error: 'Vui lòng đăng nhập bằng tài khoản Gmail.' }),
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

    return new Response(
      JSON.stringify({
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
        ...perm,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Xác thực thất bại.';
    return new Response(JSON.stringify({ error: msg }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
