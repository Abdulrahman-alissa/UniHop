// Sends the verification e-mail. With no SMTP configured it prints the link instead (local dev / tests).
import nodemailer from "nodemailer";
import { config } from "./config.js";

const transport = config.smtp.host
  ? nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    })
  : null;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export async function sendVerificationEmail(to, name, token) {
  const link = `${config.appUrl}/verify-email?token=${token}`;
  const text = `Hi ${name},\n\nConfirm your UniHop account by opening this link:\n${link}\n\nThe link expires in 24 hours. If you didn't sign up, ignore this email.`;
  const subject = "Verify your UniHop email";
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px"><h2>Welcome to UniHop, ${esc(name)}</h2><p>Confirm your email to activate your account.</p><p><a href="${link}" style="display:inline-block;background:#0b4a38;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Verify my email</a></p><p style="color:#666;font-size:13px">The link expires in 24 hours. If you didn't sign up, ignore this email.</p></div>`;
  if (config.resendApiKey) {
    // Resend's HTTP API (works on hosts that block SMTP ports, such as Render's free tier).
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.resendApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: config.mailFrom, to: [to], subject, html, text }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
    return;
  }
  if (!transport) {
    if (!config.isTest) console.log(`[mail disabled] verification link for ${to}: ${link}`);
    return;
  }
  await transport.sendMail({ from: config.mailFrom, to, subject, text, html });
}
