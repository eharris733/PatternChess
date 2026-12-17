// confirm copy, Spanish (neutral Latin American, tú). A translation of en.ts:
// same slots and variant ids.
import { v, type VariantPool } from '../variants';
import type { ConfirmCopy } from './en';

const subject: VariantPool = [
  v('s1', () => 'Confirma tu correo para PatternChess'),
  v('s2', () => 'Un clic para activar tus recordatorios de PatternChess'),
];

const preheader: VariantPool = [
  v('p1', () => 'Un clic y tus recordatorios de entrenamiento quedan activados.'),
  v('p2', () => 'Confirma esta dirección y tu plan diario empezará a llegar aquí.'),
];

export const confirmEs: ConfirmCopy = {
  slots: { subject, preheader },
  label: 'Confirma tu correo',
  body: 'Confirma esta dirección y PatternChess te avisará cuando tengas errores graves de tus partidas para corregir, además de un resumen semanal de tu progreso.',
  ignore: 'Si no lo pediste, ignora este correo y no te enviaremos nada más.',
  cta: 'Confirmar mi correo',
};
