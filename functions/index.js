'use strict';

// AI agent (Anthropic Claude) — exposed as the `cahootsAI` callable.
exports.cahootsAI = require('./cahootsAI.js').cahootsAI;

const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret, defineString } = require('firebase-functions/params');
const { logger } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');

if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();

const emailUser = defineSecret('EMAIL_USER');
const emailPass = defineSecret('EMAIL_PASS');
const appUrl = defineString('APP_URL', { default: 'https://cahoots-266ab.web.app' });

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

exports.notifyPartnerOnDispatch = onDocumentCreated(
  {
    document: 'cahoots/{cahootId}/logs/{logId}',
    secrets: [emailUser, emailPass],
    region: 'us-central1',
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const log = snap.data();
    const { cahootId, logId } = event.params;
    const { authorId, content } = log;
    if (!authorId) return;

    // Rate-limit: only notify if this is the author's first dispatch in this
    // cahoot within the last 12 hours.
    const cutoff = admin.firestore.Timestamp.fromMillis(Date.now() - TWELVE_HOURS_MS);
    const recentSnap = await db
      .collection('cahoots').doc(cahootId)
      .collection('logs')
      .where('authorId', '==', authorId)
      .where('createdAt', '>=', cutoff)
      .limit(2)
      .get();

    const otherRecent = recentSnap.docs.filter(d => d.id !== logId);
    if (otherRecent.length > 0) {
      logger.info('skip: author has filed another dispatch in last 12h', { cahootId, authorId });
      return;
    }

    const cahootSnap = await db.collection('cahoots').doc(cahootId).get();
    if (!cahootSnap.exists) return;
    const cahoot = cahootSnap.data();
    const partnerIds = (cahoot.members || []).filter(uid => uid !== authorId);
    if (partnerIds.length === 0) return;

    const [authorDoc, ...partnerDocs] = await Promise.all([
      db.collection('users').doc(authorId).get(),
      ...partnerIds.map(uid => db.collection('users').doc(uid).get()),
    ]);

    const authorName =
      cahoot.memberDetails?.[authorId]?.displayName ||
      authorDoc.data()?.displayName ||
      'your co-conspirator';

    const recipients = partnerDocs
      .map(d => d.data()?.email)
      .filter(Boolean);

    if (recipients.length === 0) {
      logger.warn('no partner emails found', { cahootId, partnerIds });
      return;
    }

    const cahootName = cahoot.name || 'your cahoot';
    const link = `${appUrl.value()}/cahoot/${cahootId}`;
    const preview = (content || '').trim().slice(0, 240);

    const subject = `${authorName} filed a dispatch`;
    const text = [
      `${authorName} just filed a dispatch in ${cahootName}.`,
      '',
      preview ? `"${preview}"` : null,
      preview ? '' : null,
      `Your co-conspirator is waiting for you to join the scheme.`,
      '',
      link,
    ].filter(l => l !== null).join('\n');

    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: emailUser.value(), pass: emailPass.value() },
    });

    await transporter.sendMail({
      from: `Cahoots <${emailUser.value()}>`,
      to: recipients.join(', '),
      subject,
      text,
    });

    logger.info('dispatch notification sent', { cahootId, authorId, recipients });
  }
);
