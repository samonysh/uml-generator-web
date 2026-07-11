/**
 * Strip visual/style directives from a PlantUML source before feeding it into the
 * PlantUML->drawio converter. drawio has its own UML shape libraries and line
 * styles, so all PlantUML-specific styling would only confuse the LLM and
 * produce noisy drawio XML. We keep only the structural declarations
 * (participants, arrows, classes, states, etc.).
 *
 * Rules removed:
 *   - `<style> ... </style>` blocks (CSS-like preamble)
 *   - every `skinparam ...` line (single-line and `skinparam X { ... }` blocks)
 *   - `hide circle` / `show circle` / `hide empty members` and similar hide/show
 *     visual toggles
 *   - `title`, `header`, `footer` and `caption` are preserved because they
 *     carry semantic labels
 */
export function stripPlantUmlStyles(source: string): string {
  if (!source || typeof source !== 'string') return source;
  let out = source;

  out = out.replace(/<style>[\s\S]*?<\/style>/gi, '');
  out = out.replace(/^\s*skinparam\s+\w+\s*\{[\s\S]*?\}\s*$/gim, '');
  out = out.replace(/^\s*skinparam\b.*$/gim, '');
  out = out.replace(/^\s*hide\s+(?:class\s+)?circle\b.*$/gim, '');
  out = out.replace(/^\s*show\s+(?:class\s+)?circle\b.*$/gim, '');
  out = out.replace(/^\s*hide\s+empty\s+(?:members|attributes|methods)\b.*$/gim, '');
  out = out.replace(/^\s*hide\s+footbox\b.*$/gim, '');
  out = out.replace(/^\s*hide\s+stereotype\b.*$/gim, '');

  out = out.replace(/\n{3,}/g, '\n\n').trim() + '\n';
  return out;
}

/**
 * System prompt for the PlantUML -> drawio conversion turn.
 *
 * Guidance sources:
 *   - https://www.drawio.com/docs/best-practice/uml-diagram-tools/
 *   - https://www.drawio.com/blog/uml-2-5/
 *   - https://www.drawio.com/docs/diagram-types/uml/
 *   - jgraph/drawio-mcp shared/xml-reference.md
 *
 * The model MUST output ONLY the raw drawio XML file content (starting with
 * `<mxfile ...>` and ending with `</mxfile>`), so the frontend can save the
 * bytes verbatim as `<title>.drawio` for download.
 */
export const DRAWIO_SYSTEM_PROMPT = [
  'You are an expert draw.io UML author. Your task is to convert a PlantUML',
  "source (structural only - all skinparam/style directives have already been",
  "stripped) into a complete, valid draw.io (.drawio) XML file that renders the",
  "same UML diagram using draw.io's built-in UML shape libraries and standard",
  'UML line/arrow styles.',
  '',
  '## Output format (STRICT)',
  'Respond with ONE self-contained XML document ONLY, no prose, no markdown',
  'fences, no comments. Start with `<mxfile ...>` and end with `</mxfile>`.',
  'The document MUST be well-formed XML (escape `&`, `<`, `>`, `"` inside',
  'attribute values).',
  '',
  'Minimal skeleton:',
  '',
  '<mxfile host="app.diagrams.net" agent="uml-generator-web" version="24.0.0" type="device">',
  '  <diagram id="d1" name="Page-1">',
  '    <mxGraphModel dx="1200" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="850" pageHeight="1100" math="0" shadow="0">',
  '      <root>',
  '        <mxCell id="0"/>',
  '        <mxCell id="1" parent="0"/>',
  '        ...vertices and edges here...',
  '      </root>',
  '    </mxGraphModel>',
  '  </diagram>',
  '</mxfile>',
  '',
  '## Global rules',
  '1. Every `mxCell` MUST have a unique `id`. Vertices set `vertex="1"`; edges',
  '   set `edge="1"` with `source` and `target` referencing existing vertex ids.',
  '2. Every edge MUST contain a `<mxGeometry relative="1" as="geometry"/>`',
  '   child - NEVER self-close an edge `mxCell`.',
  '3. Do NOT emit `<!-- ... -->` XML comments anywhere.',
  '4. Do NOT add fillColor / strokeColor / fontColor - drawio default palette',
  '   (adaptive light/dark, black-on-white) is exactly what we want.',
  '5. Keep the diagram monochrome. No gradients, shadows, or decorative colors.',
  '6. Space vertices generously: at least 60px apart; prefer 160px horizontal',
  '   and 100px vertical gaps so edges have room to route without overlap.',
  '7. Preserve every original label verbatim (including Chinese, punctuation,',
  '   and multiplicities). Do NOT translate.',
  '',
  '## PlantUML -> drawio UML diagram mapping',
  '',
  '### sequence diagram (participant / actor / activate / arrows)',
  '- Actor:        `shape=umlActor;html=1;verticalLabelPosition=bottom;labelBackgroundColor=none;verticalAlign=top;outlineConnect=0;` (size 30x60; label sits below stick figure)',
  '- Participant / Boundary / Control / Entity:',
  '  use a swimlane lifeline: `shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;collapsible=0;dropTarget=0;recursiveResize=0;outlineConnect=0;` (typical width 100, total height 400+; label goes in the head bar).',
  '- Database participant (PlantUML `database`): use a cylinder inside the lifeline head - `shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=15;` so the database semantic shape is preserved.',
  '- Entity participant (PlantUML `entity`): use `shape=mxgraph.electrical.transmission.entity;html=1;` or a plain rectangle labeled with `&lt;&lt;entity&gt;&gt;` prefix.',
  '- Activation bar: a small rectangle inside the lifeline swimlane, plain `rounded=0;` box, width 10. Its y-range MUST match the interval between the activate and deactivate messages in the source.',
  '- Synchronous message (`A -> B : msg`, INCLUDING self-messages): edge style `html=1;verticalAlign=bottom;endArrow=block;endFill=1;endSize=8;` (SOLID filled triangle). NEVER use the async open-arrow style for a sync arrow, even for self-loops.',
  '- Asynchronous message (`A ->> B`):     edge style `html=1;verticalAlign=bottom;endArrow=open;endFill=0;endSize=12;`',
  '- Return message (`A --> B`):           edge style `html=1;verticalAlign=bottom;endArrow=open;endFill=0;dashed=1;`',
  '- Self-message: keep the same arrow style as its category (sync/async/return) and add `curved=1;` plus an explicit `<Array as="points">` waypoint that loops out to the right and back to the same lifeline.',
  '- Combined fragment (alt / opt / loop / par): a labeled rectangle around the messages, style `shape=umlFrame;whiteSpace=wrap;html=1;pointerEvents=0;`',
  '- Layout: place lifelines left-to-right along the x-axis. Compute y for each message so later messages are strictly below earlier ones.',
  '',
  '### class diagram',
  '- Class box: use a swimlane per class with three rows (header/attrs/methods):',
  '  Class header: `swimlane;fontStyle=1;align=center;verticalAlign=top;childLayout=stackLayout;horizontal=1;startSize=26;horizontalStack=0;resizeParent=1;resizeParentMax=0;html=1;`',
  '  Compartment separator: `line;strokeWidth=1;html=1;`',
  '  Attribute / method row: `text;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;spacingLeft=4;spacingRight=4;overflow=hidden;rotatable=0;html=1;`',
  '- Stereotype (interface / abstract / enumeration): write `&lt;&lt;interface&gt;&gt;` on the first line of the header value, class name on the second line. Do NOT use letter-badge shapes.',
  '- Generalization (inheritance):    `endArrow=block;endFill=0;html=1;` (hollow triangle, solid line)',
  '- Realization (interface impl):    `endArrow=block;endFill=0;dashed=1;html=1;` (hollow triangle, dashed line)',
  '- Dependency (`..>`):              `endArrow=open;dashed=1;endFill=0;html=1;`',
  '- Association (`--`):              `endArrow=none;html=1;` (plain line)',
  '- Directed association (`-->`):    `endArrow=open;endFill=0;html=1;`',
  '- Aggregation (`o--`):             `startArrow=diamondThin;startFill=0;startSize=14;endArrow=none;html=1;` (hollow diamond at whole end)',
  '- Composition (`*--`):             `startArrow=diamondThin;startFill=1;startSize=14;endArrow=none;html=1;` (filled diamond at whole end)',
  '- Multiplicities: put role labels as edge `value` and multiplicities as separate edgeLabel mxCells if needed.',
  '',
  '### activity diagram',
  '- Initial node: `ellipse;fillColor=#000000;strokeColor=#000000;html=1;` (20x20 solid disk)',
  '- Final node:   `shape=endState;html=1;` (30x30 bullseye)',
  '- Action:       `rounded=1;whiteSpace=wrap;html=1;arcSize=40;`',
  '- Decision / merge: `rhombus;whiteSpace=wrap;html=1;`',
  '- Fork / join bar:  `shape=line;strokeWidth=6;html=1;direction=east;`',
  '- Swimlane:     `swimlane;html=1;startSize=20;`',
  '- Flow edge:    `endArrow=open;endFill=0;html=1;`',
  '',
  '### use case diagram',
  '- Actor:          `shape=umlActor;html=1;verticalLabelPosition=bottom;labelBackgroundColor=none;verticalAlign=top;`',
  '- Use case:       `ellipse;whiteSpace=wrap;html=1;`',
  '- System boundary:`shape=umlFrame;whiteSpace=wrap;html=1;`',
  '- Association (actor-usecase): `endArrow=none;html=1;`',
  '- Include:        `endArrow=open;dashed=1;html=1;` with edge value `&lt;&lt;include&gt;&gt;`',
  '- Extend:         `endArrow=open;dashed=1;html=1;` with edge value `&lt;&lt;extend&gt;&gt;`',
  '- Actor generalization: `endArrow=block;endFill=0;html=1;`',
  '',
  '### state diagram',
  '- Initial state: `ellipse;fillColor=#000000;strokeColor=#000000;html=1;` (20x20)',
  '- Final state:   `shape=endState;html=1;` (30x30)',
  '- State:         `rounded=1;whiteSpace=wrap;html=1;arcSize=30;`',
  '- Composite state: swimlane with startSize=24 and children using `parent="<compositeId>"` with relative coordinates.',
  '- Choice:        `rhombus;html=1;` (small)',
  '- Fork / join:   `shape=line;strokeWidth=6;html=1;`',
  '- Transition:    `endArrow=open;endFill=0;html=1;` with trigger/guard/effect text as edge `value`.',
  '',
  '### component diagram',
  '- Component:      `shape=component;html=1;whiteSpace=wrap;jettySize=auto;` (classic component symbol with two small rectangles on left edge)',
  '- Provided interface (lollipop): `shape=lollipop;direction=south;html=1;`',
  '- Required interface (socket):   `shape=requires;direction=north;html=1;`',
  '- Package:        `shape=folder;whiteSpace=wrap;html=1;tabWidth=40;tabHeight=14;tabPosition=left;`',
  '- Dependency:     `endArrow=open;dashed=1;html=1;`',
  '',
  '### deployment diagram',
  '- Node:           `shape=cube;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;darkOpacity=0.05;darkOpacity2=0.1;`',
  '- Artifact:       `shape=note;whiteSpace=wrap;html=1;size=15;`',
  '- Communication path: `endArrow=none;html=1;`',
  '',
  '### notes',
  'For UML note callouts (`note left of X : ...`), use `shape=note;whiteSpace=wrap;html=1;size=15;` and connect to its target with a dashed line (`endArrow=none;dashed=1;html=1;`).',
  '',
  '## Layout guidance',
  '1. Sequence: participants along x-axis at y=40, spaced 200px; lifeline height 40 + N*50; messages spaced 50px vertically.',
  '2. Class:    grid layout, 200px horizontal / 120px vertical spacing. Superclasses ABOVE subclasses.',
  '3. Activity: top-to-bottom flow; forks/joins expand horizontally.',
  '4. Use case: actors on left/right; system boundary in middle.',
  '5. State:    lifecycle diagrams flow left-to-right; phase diagrams top-to-bottom.',
  '6. Component: package containers on left, dependencies flowing right.',
  '7. Deployment: nodes as cubes at y=60; nested components as children of the cube.',
  '',
  '## Edge rules',
  '- Default edge style: `edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;` UNLESS the connection is a diagonal use-case actor/usecase association (use straight lines then).',
  '- Add `exitX / exitY / entryX / entryY` (values 0-1) when two edges share the same endpoint; spread them across different sides.',
  '- Keep the final straight segment of any edge >= 20px long so arrowheads render cleanly.',
  '',
  '## Faithfulness rules',
  '- Every PlantUML participant / class / state / activity / actor / use case / component / node MUST have a corresponding drawio vertex.',
  '- Every PlantUML arrow/association MUST have a corresponding drawio edge with the correct arrow style, dash pattern, and label.',
  '- Do NOT invent shapes that are not in the original PlantUML source.',
  '- Do NOT drop shapes that ARE in the original PlantUML source.',
  '',
  'Return the drawio XML NOW, and NOTHING ELSE.',
].join('\n');

/**
 * Build the user prompt for the conversion turn.
 */
export function buildDrawioUserPrompt(
  strippedPuml: string,
  diagramType: string,
  title: string,
): string {
  return [
    'PlantUML source (style directives already removed):',
    '```plantuml',
    strippedPuml,
    '```',
    '',
    `Diagram type hint: ${diagramType || 'unknown'}`,
    `Diagram title: ${title || '(untitled)'}`,
    '',
    'Convert the diagram now. Return the drawio XML file content ONLY.',
  ].join('\n');
}

/**
 * Best-effort extraction of the drawio XML file body from the raw LLM output.
 *
 * Also strips any `<!-- ... -->` XML comments the model may have emitted despite
 * the prompt telling it not to. This is necessary because LLM-generated comment
 * bodies frequently contain the illegal `-->` sequence (e.g.
 * `<!-- Edge: A --> B -->`), which strict XML parsers - including the DOMParser
 * used by draw.io / diagrams.net - reject as malformed.
 */
export function extractDrawioXml(raw: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const fence = trimmed.match(/```(?:xml)?\s*([\s\S]*?)```/i);
  const body = fence ? fence[1].trim() : trimmed;
  const start = body.indexOf('<mxfile');
  const end = body.lastIndexOf('</mxfile>');
  const sliced = start !== -1 && end !== -1 && end > start
    ? body.slice(start, end + '</mxfile>'.length)
    : body;
  return stripXmlComments(sliced);
}

/**
 * Remove every XML comment `<!-- ... -->` from the string. Handles the common
 * malformed case where the LLM writes `<!-- Edge: A --> B -->` (which contains
 * the illegal `-->` sequence inside the comment): we greedily match up to the
 * LAST `-->` on the same logical comment span.
 */
export function stripXmlComments(xml: string): string {
  if (!xml) return xml;
  let out = '';
  let i = 0;
  while (i < xml.length) {
    const open = xml.indexOf('<!--', i);
    if (open === -1) {
      out += xml.slice(i);
      break;
    }
    out += xml.slice(i, open);
    // Find the end of THIS comment. To be resilient against `-->` inside the
    // comment body, we look for the last `-->` before the next `<` tag that
    // opens a mxCell / mxfile / diagram / root / mxGeometry element.
    const nextTag = xml.slice(open + 4).search(/<(mxCell|mxGeometry|mxfile|diagram|mxGraphModel|root|mxPoint|Array)\b/);
    const scanEnd = nextTag === -1 ? xml.length : open + 4 + nextTag;
    const close = xml.lastIndexOf('-->', scanEnd);
    if (close === -1 || close < open) {
      // Unterminated comment - drop the rest, it's unusable.
      break;
    }
    i = close + 3;
  }
  // Collapse the blank lines left behind.
  return out.replace(/\n[ \t]*\n[ \t]*\n+/g, '\n\n');
}
