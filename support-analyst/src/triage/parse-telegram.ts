import { LEGACY_WATCH_PREFIX, WATCH_PREFIX } from '../notify/format.js';
import type { AlertChannel, ParsedTelegramAlert } from './types.js';

/** Strips Telegram HTML tags / entities enough to parse labels reliably. */
export function stripTelegramMarkup(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<a\s+[^>]*href="([^"]*)"[^>]*>.*?<\/a>/gi, '$1')
    .replace(/<\/?[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\u00a0/g, ' ')
    .trim();
}

function field(plain: string, label: RegExp): string | undefined {
  const match = plain.match(label);
  const value = match?.[1]?.trim();
  if (!value || /^nao identificado$/i.test(value)) return undefined;
  return value;
}

function detectChannel(plain: string): AlertChannel {
  const head = plain.slice(0, 40).toUpperCase();
  if (head.includes('[NEGÓCIO]') || head.includes('[NEGOCIO]')) return 'NEGOCIO';
  if (head.includes('[KIBANA]')) return 'KIBANA';
  // [VIGIA] since TAP-209; [ANALISTA] in older messages. Both are the Support Analyst watch.
  if (head.includes(WATCH_PREFIX) || head.includes(LEGACY_WATCH_PREFIX)) return 'ANALISTA';
  if (head.includes('[MONITOR EXTERNO]')) return 'MONITOR_EXTERNO';
  if (head.includes('[CAIXA]')) return 'CAIXA';
  return 'UNKNOWN';
}

function normalizeEnvironment(value?: string): ParsedTelegramAlert['environment'] {
  if (!value) return undefined;
  const lower = value.toLowerCase();
  if (lower.includes('prd') || lower.includes('produção') || lower.includes('producao')) return 'prd';
  if (lower.includes('dev')) return 'dev';
  return value.trim();
}

function isRecovered(plain: string, state?: string): boolean {
  const blob = `${state ?? ''} ${plain}`.toLowerCase();
  return (
    /\brecuperado\b/.test(blob) ||
    /\bresolvido\b/.test(blob) ||
    /\bok\b/.test(blob) ||
    /\brecovered\b/.test(blob) ||
    /\bactive\s*:\s*false\b/.test(blob) ||
    state?.toLowerCase() === 'ok'
  );
}

/**
 * Parses a pasted Telegram alert (HTML or plain). Does not call the network.
 * Missing fields stay undefined — heuristics degrade to INCONCLUSIVO instead of guessing.
 */
export function parseTelegramAlert(text: string): ParsedTelegramAlert {
  const rawText = text.trim();
  const plain = stripTelegramMarkup(rawText);
  const channel = detectChannel(plain);
  const ruleName =
    field(plain, /Regra:\s*(.+)$/im) ??
    field(plain, /Detector:\s*(.+)$/im);
  const detectorId = channel === 'ANALISTA' ? field(plain, /Detector:\s*(.+)$/im) : undefined;
  const state =
    field(plain, /Estado:\s*([^|\n]+)/i) ??
    (/\bSEV[123]\b/i.test(plain) ? plain.match(/\b(SEV[123])\b/i)?.[1] : undefined);
  const environment = normalizeEnvironment(field(plain, /Ambiente:\s*([^|\n]+)/i));
  const empresa = field(plain, /Empresa:\s*(.+)$/im);
  const horarioBr = field(plain, /Hor[aá]rio:\s*([^\n(]+)/i) ?? field(plain, /Desde:\s*([^\n(]+)/i);
  const firstLine = plain.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
  return {
    channel,
    ruleName: ruleName?.replace(/^<|>$/g, '').trim(),
    detectorId,
    state: state?.trim(),
    recovered: isRecovered(plain, state),
    environment,
    empresa,
    horarioBr: horarioBr?.trim(),
    headline: firstLine,
    rawText,
  };
}
