import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { ObjectId } from 'mongodb';
import nodemailer from 'nodemailer';
import { getDB } from '../config/database.js';

const router = Router();

const ACCESS_SECRET   = process.env.JWT_ACCESS_SECRET   || 'access_secret_dev';
const REFRESH_SECRET  = process.env.JWT_REFRESH_SECRET  || 'refresh_secret_dev';
const GOOGLE_CLIENT_ID     = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const GOOGLE_REDIRECT_URI  = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/auth/google/callback';
const FRONTEND_URL         = process.env.FRONTEND_URL   || 'http://localhost:5173';

const mailer = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
});

function generateTokens(userId) {
  const accessToken = jwt.sign({ userId: userId.toString() }, ACCESS_SECRET, {
    expiresIn: '15m',
  });
  const refreshToken = jwt.sign({ userId: userId.toString() }, REFRESH_SECRET, {
    expiresIn: '7d',
  });
  return { accessToken, refreshToken };
}

async function saveRefreshToken(db, userId, refreshToken) {
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await db.collection('refreshTokens').insertOne({ userId, token: refreshToken, expiresAt });
}

router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password)
      return res.status(400).json({ error: 'nome, email e senha são obrigatórios.' });

    const db = getDB();
    if (await db.collection('users').findOne({ email }))
      return res.status(409).json({ error: 'E-mail já cadastrado.' });

    const passwordHash = await bcrypt.hash(password, 12);
    const now = new Date();
    const result = await db.collection('users').insertOne({
      name, email, passwordHash, cart: [], createdAt: now, updatedAt: now,
    });

    const userId = result.insertedId;
    const tokens = generateTokens(userId);
    await saveRefreshToken(db, userId, tokens.refreshToken);

    res.status(201).json({ ...tokens, user: { _id: userId, name, email } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ error: 'email e senha são obrigatórios.' });

    const db = getDB();
    const user = await db.collection('users').findOne({ email });
    if (!user || !(await bcrypt.compare(password, user.passwordHash)))
      return res.status(401).json({ error: 'Credenciais inválidas.' });

    const tokens = generateTokens(user._id);
    await saveRefreshToken(db, user._id, tokens.refreshToken);

    res.json({ ...tokens, user: { _id: user._id, name: user.name, email: user.email } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno.' });
  }
});

router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken)
      return res.status(400).json({ error: 'refreshToken é obrigatório.' });

    let payload;
    try { payload = jwt.verify(refreshToken, REFRESH_SECRET); }
    catch { return res.status(401).json({ error: 'Refresh token inválido ou expirado.' }); }

    const db = getDB();
    const stored = await db.collection('refreshTokens').findOne({ token: refreshToken });
    if (!stored || stored.expiresAt < new Date())
      return res.status(401).json({ error: 'Refresh token inválido ou expirado.' });

    await db.collection('refreshTokens').deleteOne({ token: refreshToken });

    const userId = new ObjectId(payload.userId);
    const tokens = generateTokens(userId);
    await saveRefreshToken(db, userId, tokens.refreshToken);

    res.json(tokens);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno.' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) {
      const db = getDB();
      await db.collection('refreshTokens').deleteOne({ token: refreshToken });
    }
    res.json({ message: 'Logout realizado.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno.' });
  }
});


router.get('/google', (req, res) => {
  if (!GOOGLE_CLIENT_ID) {
    return res.status(500).json({ error: 'Google OAuth não configurado no servidor.' });
  }

  const params = new URLSearchParams({
    client_id:     GOOGLE_CLIENT_ID,
    redirect_uri:  GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope:         'openid email profile',
    access_type:   'offline',
    prompt:        'select_account',
  });

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

router.get('/google/callback', async (req, res) => {
  const { code, error } = req.query;

  if (error || !code) {
    return res.redirect(`${FRONTEND_URL}/?auth_error=google_cancelled`);
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id:     GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri:  GOOGLE_REDIRECT_URI,
        grant_type:    'authorization_code',
      }),
    });

    const tokenData = await tokenRes.json();
    if (!tokenData.id_token) {
      console.error('Google token error:', tokenData);
      return res.redirect(`${FRONTEND_URL}/?auth_error=google_token`);
    }


    const googlePayload = await verifyGoogleIdToken(tokenData.id_token);
    if (!googlePayload) {
      return res.redirect(`${FRONTEND_URL}/?auth_error=google_invalid_token`);
    }

    const { sub: googleId, email, name, picture } = googlePayload;
    const db = getDB();

    let user = await db.collection('users').findOne({
      $or: [{ googleId }, { email }],
    });

    const now = new Date();

    if (!user) {
      const result = await db.collection('users').insertOne({
        name,
        email,
        googleId,
        picture: picture || '',
        cart: [],
        createdAt: now,
        updatedAt: now,
      });
      user = { _id: result.insertedId, name, email };
    } else {
      await db.collection('users').updateOne(
        { _id: user._id },
        { $set: { googleId, picture: picture || '', updatedAt: now } }
      );
    }

    const tokens = generateTokens(user._id);
    await saveRefreshToken(db, user._id, tokens.refreshToken);


    const params = new URLSearchParams({
      accessToken:  tokens.accessToken,
      refreshToken: tokens.refreshToken,
      userName:     user.name || name,
      userEmail:    user.email || email,
      userId:       user._id.toString(),
    });

    res.redirect(`${FRONTEND_URL}/?${params}`);
  } catch (err) {
    console.error('Google callback error:', err);
    res.redirect(`${FRONTEND_URL}/?auth_error=google_server`);
  }
});

async function verifyGoogleIdToken(idToken) {
  try {
    const certsRes = await fetch('https://www.googleapis.com/oauth2/v3/certs');
    const certs = await certsRes.json();

    const [headerB64] = idToken.split('.');
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString());

    const jwk = certs.keys.find((k) => k.kid === header.kid);
    if (!jwk) throw new Error('JWK não encontrado para kid: ' + header.kid);

    const { createPublicKey } = await import('crypto');
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });

    const payload = jwt.verify(idToken, publicKey, {
      algorithms: ['RS256'],
      audience:   GOOGLE_CLIENT_ID,
      issuer:     ['accounts.google.com', 'https://accounts.google.com'],
    });

    return payload;
  } catch (err) {
    console.error('verifyGoogleIdToken error:', err.message);
    return null;
  }
}


router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email)
      return res.status(400).json({ error: 'E-mail é obrigatório.' });

    const db = getDB();
    const user = await db.collection('users').findOne({ email });

    if (!user) {
      return res.json({ message: 'Se este e-mail estiver cadastrado, você receberá as instruções.' });
    }

    if (!user.passwordHash) {
      return res.json({ message: 'Se este e-mail estiver cadastrado, você receberá as instruções.' });
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await db.collection('passwordResets').deleteMany({ userId: user._id });
    await db.collection('passwordResets').insertOne({
      userId: user._id,
      tokenHash: resetTokenHash,
      expiresAt,
      createdAt: new Date(),
    });

    const resetLink = `${FRONTEND_URL}/reset-password?token=${resetToken}&email=${encodeURIComponent(email)}`;

    await mailer.sendMail({
      from: `"Spr1nta" <${process.env.GMAIL_USER}>`,
      to: email,
      subject: 'Redefinição de senha — Spr1nta',
      html: `
        <div style="font-family: Montserrat, Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px;">
          <h2 style="margin-bottom: 8px; font-size: 22px;">Redefinir sua senha</h2>
          <p style="color: #555; font-size: 15px; line-height: 1.5;">
            Recebemos uma solicitação para redefinir a senha da sua conta.
            Clique no botão abaixo para criar uma nova senha.
          </p>
          <a href="${resetLink}"
             style="display:inline-block; margin: 24px 0; padding: 14px 32px;
                    background: #000; color: #fff; border-radius: 10px;
                    text-decoration: none; font-weight: 700; font-size: 15px;">
            Redefinir senha
          </a>
          <p style="color: #999; font-size: 13px;">
            Este link expira em <strong>1 hora</strong>.<br/>
            Se você não solicitou a redefinição, ignore este e-mail.
          </p>
        </div>
      `,
    });

    res.json({ message: 'Se este e-mail estiver cadastrado, você receberá as instruções.' });
  } catch (err) {
    console.error('forgot-password error:', err);
    res.status(500).json({ error: 'Erro interno ao enviar o e-mail.' });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const { token, email, newPassword } = req.body;

    if (!token || !email || !newPassword)
      return res.status(400).json({ error: 'token, email e newPassword são obrigatórios.' });

    if (newPassword.length < 6)
      return res.status(400).json({ error: 'A nova senha deve ter no mínimo 6 caracteres.' });

    const db = getDB();
    const user = await db.collection('users').findOne({ email });
    if (!user)
      return res.status(400).json({ error: 'Token inválido ou expirado.' });

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const resetDoc = await db.collection('passwordResets').findOne({
      userId:    user._id,
      tokenHash,
      expiresAt: { $gt: new Date() },
    });

    if (!resetDoc)
      return res.status(400).json({ error: 'Token inválido ou expirado.' });

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await db.collection('users').updateOne(
      { _id: user._id },
      { $set: { passwordHash, updatedAt: new Date() } }
    );

    await db.collection('refreshTokens').deleteMany({ userId: user._id });

    await db.collection('passwordResets').deleteOne({ _id: resetDoc._id });

    res.json({ message: 'Senha redefinida com sucesso.' });
  } catch (err) {
    console.error('reset-password error:', err);
    res.status(500).json({ error: 'Erro interno.' });
  }
});

export default router;