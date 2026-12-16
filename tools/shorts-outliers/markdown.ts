// Playbooks and steal plans as Markdown, easy to read, paste or hand to Claude.

import type { Playbook, StealPlan, VideoAnalysis } from './analyze.ts';
import type { Outlier } from './score.ts';
import { compact } from './report.ts';

const url = (id: string) => `https://www.youtube.com/shorts/${id}`;
/** Claude sometimes quotes a hook itself; quote it exactly once. */
export const quoted = (s: string) => `"${s.trim().replace(/^["“'‘]+|["”'’]+$/g, '')}"`;

export function playbookMarkdown(niche: string, date: string, playbook: Playbook, byId: Map<string, Outlier>): string {
  const out = [`# ${niche}: formats breaking out (${date})`, ''];
  playbook.formats.forEach((f, i) => {
    out.push(`## ${i + 1}. ${f.name}`, '', `*${f.format} · fit: ${f.fit}*`, '', f.summary, '', `**Why it works.** ${f.whyItWorks}`, '');
    out.push('**Recipe**', '', '```', f.recipe, '```', '');
    out.push('**Hooks**', '', ...f.hookTemplates.map((h) => `- ${h}`), '');
    out.push(`**Production.** ${f.production}`, '');
    out.push('**Your versions**', '');
    for (const idea of f.ideas) out.push(`- **${idea.title}**: ${quoted(idea.hook)} ${idea.outline}`);
    out.push('', '**Examples**', '');
    for (const id of f.exampleVideoIds) {
      const o = byId.get(id);
      out.push(o ? `- [${o.video.title}](${url(id)}) · ${o.channel.title} · ${compact(o.video.views)} views, ${o.score.toFixed(0)}×` : `- ${url(id)}`);
    }
    out.push('');
  });
  if (playbook.skip.length) {
    out.push('## Breaking out, but skip', '');
    for (const s of playbook.skip) out.push(`- **${s.name}**: ${s.why}`);
    out.push('');
  }
  return out.join('\n');
}

export function analysisMarkdown(a: VideoAnalysis): string[] {
  return [
    `**Format:** ${a.formatName} (${a.format}, ${a.language})`,
    '',
    `**Hook (${a.hook.type}):** ${a.hook.firstSeconds}`,
    '',
    a.hook.whyItStops,
    '',
    '**Beats**',
    '',
    ...a.beats.map((b) => `- ${b.at}: ${b.what}`),
    '',
    '**Why it worked**',
    '',
    ...a.whyItWorked.map((w) => `- ${w}`),
    '',
    '**Recipe**',
    '',
    '```',
    a.recipe,
    '```',
    '',
    `**Production:** ${[
      a.production.footage,
      a.production.faceOnCamera ? 'face on camera' : 'no face',
      a.production.voiceover ? 'voiceover' : 'no voiceover',
      a.production.onScreenText ? 'on-screen text' : null,
      a.production.music ? 'music' : null,
      `${a.production.effort} effort`,
    ]
      .filter(Boolean)
      .join(', ')}`,
    a.usesOthersFootage ? '\n> Built from other creators\' clips. Reuse the format only, with your own footage.' : '',
  ];
}

export function stealMarkdown(o: Outlier, plan: StealPlan, scored: boolean): string {
  const out = [
    `# Steal this format: ${plan.formatName}`,
    '',
    `[${o.video.title}](${url(o.video.id)}) · ${o.channel.title} · ${compact(o.video.views)} views` +
      (scored ? `, ${o.score.toFixed(1)}× what the channel's Shorts were getting` : ''),
    '',
    ...analysisMarkdown(plan),
    '',
    `## For you (fit: ${plan.adaptation.fit})`,
    '',
    `${plan.adaptation.idea}`,
    '',
    `Hook: ${quoted(plan.adaptation.hook)}`,
    '',
    plan.adaptation.note,
    '',
  ];
  plan.scripts.forEach((s, i) => {
    out.push(`## Script ${i + 1}: ${s.title}`, '', `**Hook:** ${s.hook}`, '', '| When | On screen | Voiceover |', '|---|---|---|');
    for (const b of s.beats) out.push(`| ${cell(b.at)} | ${cell(b.onScreen)} | ${cell(b.voiceover)} |`);
    out.push('', `**Caption:** ${s.caption}`, '', `**To make:** ${s.whatToMake}`, '');
  });
  return out.join('\n');
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
