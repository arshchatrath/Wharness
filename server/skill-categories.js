const rules = [
  ['3D & Blender', /blender|img2threejs|manimgx|^anatomy$/],
  ['Animation & Video', /animat|video|ffmpeg|hyperframes|remotion|manim|lemo|wowclip|^brag$|^(?:create|update)-pet$|^pets$|blender-(?:cloth|hair|geometry|simulation|rendering|facial|workflow)/],
  ['Art & Design', /art$|brandkit|canvas|illustrat|imagegen|image-to-code|rangoli|p5|design|^cook$|blender-(?:character|clothing|hair|sculpt|stylized|environment|lighting|time|weather|texture|pbr)|(?:^|-)pet(?:s|$)/],
  ['Web & UI', /frontend|react|website|web-design|^sites|webapp|ui$|image-to-code|stitch|cook$|p5|vercel-composition|design-report|(?:light|dark)-mode/],
  ['Software Development', /sdk|fastapi|python|react|development|clean-commits|graphify|orch-|codex|^openai-docs$|mcp-server|^playwright|^pony|^security-audit|site[s-]|system-design|^review-agent$|code$|^create-statusline$/],
  ['AI & Agents', /ai-sdk|(?:^|-)llm|openai-docs|^find-skills$|^skill-|agent|mcp|plugin-management|import-memory|^full-output-enforcement$/],
  ['Testing & Review', /(?:^|-)test(?:ing|s|$)|review|audit|qa$|babysit|playwright|clean-commits|orch-fix|guidelines/],
  ['Deployment & Operations', /deploy|vercel-cli|vercel-optimize|production|pipeline|schedules|statusline|babysit|operating|tracker|blender-export/],
  ['Automation & Integrations', /automation|workflow|computer-use|browser|playwright|mcp|^google-workspace$|plugin-management|schedules|skill-installer|live-control|organize-space|maintain-space|vercel-cli|orch-/],
  ['Research & Analysis', /research|seo|analysis|analytics|financial|financial-budget|forecast|market-trends|legal-memorandum|investment|experiment|^visualize$/],
  ['Writing & Documents', /article|writing|^caveman$|^docs$|^docx$|^documents$|^pdf$|^write-page$|memorandum|memo$|letterhead|^morning$|google-workspace|design-report|^full-output-enforcement$/],
  ['Slides & Presentation', /pptx?|presentation|slides|business-review|team-alignment|^visualize$/],
  ['Spreadsheets & Data', /spreadsheet|excel|xlsx|dashboard|analytics|tracker|forecast|budget|calendar|sales-pipeline/],
  ['Templates & Planning', /template|^cook$|kickoff|alignment|onboarding|organize-space|manage-schedules|^morning$|^orch-|design-report/],
];

export function categoriesFor(skill) {
  const name = skill.name.toLowerCase();
  const categories = rules.filter(([, pattern]) => pattern.test(name)).map(([category]) => category);
  if (categories.length) return categories;
  const summary = skill.description.toLowerCase();
  const fromDescription = [
    ['Software Development', /\b(?:codebase|programming|software|git|api)\b/],
    ['Web & UI', /\b(?:website|frontend|layout|interface)\b/],
    ['Art & Design', /\b(?:illustration|graphics|design|image)\b/],
    ['Writing & Documents', /\b(?:writing|documents?|markdown)\b/],
    ['Research & Analysis', /\b(?:research|analysis|reports?)\b/],
    ['Automation & Integrations', /\b(?:automation|integrat\w*|workflows?)\b/],
  ].filter(([, pattern]) => pattern.test(summary)).map(([category]) => category);
  return fromDescription.length ? fromDescription : ['General'];
}
