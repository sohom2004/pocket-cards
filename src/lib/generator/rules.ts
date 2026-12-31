/**
 * What a person's trade and wording mean for a card: which directions suit them, which colours,
 * which formats and shapes, and where their logo can be read. Shared by the offline designer and
 * the AI path, so both obey the same rules.
 *
 * Everything here is data plus small pure functions; nothing is keyed to a particular company.
 *
 * Contents (line):
 *    22  Word matching
 *    77  Fields: trades, their layouts and taste
 *   248  Subjects and drawings
 *   353  Leading contact, moods, readBrief
 *   452  Colour
 *   492  Formats and shapes
 *   539  Logo
 */
import { getFormat, type FormatId, type LayoutId, type TypographyId } from "../catalog";
import type { CardSpec, GenerateRequest, MotifId } from "../types";
import { contrast, distance, hexToHsl, hslToHex, isNeutral, luminance } from "./color";
import type { SiteContext } from "./context";

/* ------------------------------ word matching ----------------------------- */

/** "photograph*" matches a prefix; anything else matches whole words (with an optional plural s). */
function compile(words: string): RegExp {
  const alts = words.split(",").map((w) => {
    const t = w.trim();
    const esc = t.replace(/\*$/, "").replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[ -]/g, "[\\s-]?");
    return t.endsWith("*") ? `${esc}[\\p{L}]*` : `${esc}s?`;
  });
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join("|")})(?![\\p{L}\\p{N}])`, "giu");
}

const NEGATED = /(?:\b(?:no|not|non|never|without|avoid|nothing|isn't|don't)\s+(?:\w+\s+)?(?:too\s+)?)$/i;

/** Distinct words of `re` that occur in `text` and are not negated ("not playful"). */
function hits(re: RegExp, text: string): number {
  const seen = new Set<string>();
  for (const m of text.matchAll(re)) if (!NEGATED.test(text.slice(Math.max(0, m.index - 24), m.index))) seen.add(m[0].toLowerCase());
  return seen.size;
}

/*
 * The lists below hold words that name a trade and nothing else. Everyday words (energy, power, light,
 * sound, bridge, roots, clean, school) live in moods and idioms too, so they count only inside a
 * phrase that settles the meaning ("solar panels", "bridge engineer"). Mind what a prefix also matches:
 * "opera*" is every operations manager, "pipe*" every sales pipeline.
 */

/** Phrases whose words would point at the wrong trade, rewritten before matching. */
const REWRITES: Array<[RegExp, string]> = [
  [/\b(solutions?|software|cloud|data|enterprise|systems?|security|technical|platform|network|it) architects?\b/gi, "software"],
  [/\blandscape (architect\w*|design\w*|garden\w*)\b/gi, "gardener"],
  [/\b(sound|audio|mixing|mastering|recording) engineers?\b/gi, "music producer"],
  [/\b(interior|furniture) (design\w*|architect\w*|decorat\w*)\b/gi, "interior"],
  [/\b(ux|ui|product|web) design(er)?s?\b/gi, "software design studio"],
  [/\bdesign engineers?\b/gi, "software"],
  [/\bfashion design(er)?s?\b/gi, "fashion"],
  [/\bprivate (equity|bank\w*|wealth)\b/gi, "bank"],
  [/\breal[- ]estate\b/gi, "realestate"],
  [/\bsmall business(es)?\b/gi, ""],
  [/\b(yoga|pilates|meditation|breathing|dance|music) (teacher|coach|instructor|trainer)s?\b/gi, "$1"],
  [/\b(handmade|bespoke|fine) jewel\w*/gi, "jewellery"],
  [/\bpersonal train\w*/gi, "fitness"],
  [/\b(general|legal|corporate|in-house) counsel\b|\b(intellectual property|estate planning)\b/gi, "lawyer"],
  [/\b(house ?painter|painter (and|&) decorator|painting (and|&) decorating)s?\b/gi, "decorating contractor"],
  [/\bproperty develop\w*/gi, "construction"],
  [/\bplant nurser(y|ies)\b/gi, "garden centre"],
  [/\b(bus|coach|train) (conductor|driver)s?\b|\bcoach (hire|tours?)\b/gi, "transport"],
  [/\b(lighting|sound) design\w*/gi, "theatre"],
  [/\b(wild|sun|corn)flower\b/gi, ""],
  [/\bcommunity build\w*/gi, "community work"],
  // Idioms that only borrow a trade's word.
  [/\bold[- ]school\b|\bgame[- ]chang\w+|\bbread and butter\b|\bred carpet\b|\b(food|blood) banks?\b|\bfarm[- ]to[- ](table|fork)\b|\bhot dogs?\b|\bcatering to\b|\b(team|brand|relationship|bridge)[- ]build\w*|\b(server|wind) farms?\b/gi, ""],
];

/* ---------------------------------- fields --------------------------------- */

export interface FieldColor {
  name: string;
  brand: string;
  second?: string;
}

export type Shape = "square" | "notched" | "ticket" | "slim" | "portrait";

export interface Field {
  id: string;
  label: string;
  words: RegExp;
  /** Law, money, audit: no bright fields, no novelty effects, whatever the model says. */
  conservative?: boolean;
  colors: FieldColor[];
  /** Recipe ids per slot: quiet, modern, with character. Order is preference. */
  directions: [string[], string[], string[]];
  /** Unconventional formats that make sense for this trade, best first. */
  shapes: Shape[];
}

const f = (id: string, label: string, words: string, colors: Array<[string, string, string?]>, directions: Field["directions"], shapes: Shape[], conservative = false): Field => ({
  id, label, words: compile(words), colors: colors.map(([name, brand, second]) => ({ name, brand, second })), directions, shapes, conservative,
});

export const FIELDS: Field[] = [
  f("legal-finance", "law and finance",
    "law, lawyer, law firm, attorney*, solicitor, barrister, advocate, notar*, accountan*, accounting, bookkeep*, audit, auditing, auditor, tax, taxation, bank, banker, banking, wealth manage*, wealth advis*, insurance, actuar*, fiduciary, paralegal, financial advis*, finance, investment*, hedge fund, mortgage",
    [["Navy", "#1f3a5f", "#a98b5b"], ["Oxblood", "#6d2230", "#b79a72"], ["Forest", "#23493a", "#a9935f"], ["Slate Blue", "#33506b", "#8f9ba5"], ["Petrol", "#1c4a52", "#b39a6a"]],
    [["heritage", "swiss"], ["swiss", "studio"], ["monogram", "marble"]], ["slim"], true),
  f("health", "health and care",
    "healthcare, mental health, public health, health visitor, dentist*, dental, orthodont*, doctor, physician, surgeon, clinic*, medical, medicine, hospital, nurse, nursing, therap*, psychotherap*, physio, physiotherap*, psycholog*, psychiatr*, counsellor, counselor, counselling, counseling, pediatric*, paediatric*, yoga, pilates, meditation, reiki, sound bath, mindfulness, nutritionist*, dietitian, dietician, midwife, midwives, doula, vet, veterinar*, optometr*, optician, pharmac*, chiropract*, osteopath*, carer, caregiver, massage",
    [["Sea Green", "#3d8a7d", "#f0b79a"], ["Clear Sky", "#3f7fae", "#f3c79b"], ["Soft Coral", "#cf6f5b", "#7fb5a8"], ["Sage", "#66896c", "#e3c39a"], ["Lavender", "#7a6fae", "#e6b8b8"]],
    [["calm", "editorial"], ["studio", "swiss"], ["badge", "monogram"]], ["portrait", "square"]),
  f("photo", "photography and portraiture",
    "photo, photograph*, photojournal*, portraitist, retouch*, cinematograph*, videograph*",
    [["Terracotta", "#a45f3f", "#d9b48f"], ["Umber", "#7b5842", "#cfae86"], ["Champagne", "#a98654", "#dcc9a8"], ["Olive", "#6c6b45", "#cdb88b"], ["Mulberry", "#7a3f4f", "#d6aca0"]],
    [["editorial", "pearl"], ["swiss", "studio"], ["monogram", "noir-luxe"]], ["square", "portrait"]),
  f("beauty", "beauty, weddings and flowers",
    "beauty, salon, makeup, make-up, hairdress*, hairstyl*, hair stylist, hair salon, nail salon, nail artist, nail technician, lash, brow, skincare, cosmetic*, aesthetician, wedding, bridal, bride, florist*, floral, flower, stylist, perfume*, fragrance, spa, fashion, couture, boutique",
    [["Dusty Rose", "#b0697a", "#d8b48c"], ["Sage", "#6f8666", "#d9b7a0"], ["Plum", "#6f3f5c", "#d2a48f"], ["Clay Pink", "#b8705d", "#c9b79a"], ["Champagne", "#a58457", "#d9b3ab"]],
    [["pearl", "editorial"], ["calm", "studio"], ["monogram", "craft", "noir-luxe"]], ["portrait", "square"]),
  f("food", "food and craft",
    "food*, restaurant*, chef, cook, cafe, café, coffee, roaster*, barista, bakery, baker, bakeries, pastr*, patisserie, chocolat*, caterer, catering, wine*, winery, sommelier, brewer*, distiller*, cocktail bar, wine bar, pub, bartender, deli, tea room, tea house, tea merchant, butcher, fishmonger, greengrocer, cheese*, craft beer, crafts, craftsman, craftswoman, handmade, artisan*, potter, pottery, ceramic*, woodwork*, carpent*, leatherwork*, bistro",
    [["Terracotta", "#ad5230", "#d9a441"], ["Roast Brown", "#6a402a", "#c98b4e"], ["Olive", "#646b34", "#d2963f"], ["Paprika", "#b33d25", "#e0b469"], ["Ink Green", "#2f4f3e", "#d59a5b"]],
    [["craft", "heritage"], ["studio", "craft"], ["poster", "monogram"]], ["square", "portrait"]),
  f("events", "nightlife, stage and events",
    "dj, techno, club night*, nightclub, clubbing, nightlife, rapper, rap, hip hop, edm, electronic music, music producer, record producer, festival, promoter, event plan*, event manage*, event product*, event, theatre, theater, actor, actress, comedian, dancer, dance, entertainer, mc",
    [["Signal Coral", "#ff5a3c", "#ffc24b"], ["Ultraviolet", "#7a3cf0", "#ff5fae"], ["Electric Blue", "#2b55ff", "#37e0d0"], ["Hot Magenta", "#e0277d", "#ffa63d"], ["Acid Teal", "#12b5a0", "#f2e14b"]],
    [["swiss", "poster"], ["glow", "studio"], ["aurora", "poster"]], ["ticket", "square"]),
  f("creative", "creative studios",
    "design, designer, designing, art director, artist*, fine art, artwork, art gallery, creative director, creative agency, creative studio, design studio, illustrat*, animat*, motion design*, motion graphics, film*, video*, branding, typograph*, tattoo*, curator, sculpt*, painter, gaming, game develop*, game design*, video game*, games studio, vfx, copywrit*, advertising",
    [["Vermilion", "#f0492e", "#ffc845"], ["Cobalt", "#2447e0", "#ff8f6b"], ["Magenta", "#d42a7a", "#ffb13d"], ["Emerald", "#0d8a62", "#ffcf4a"], ["Violet", "#6a3fe0", "#ff8a5c"], ["Marigold", "#f2a516", "#e2502f"]],
    [["swiss", "editorial"], ["studio", "glow"], ["poster", "aurora"]], ["square"]),
  f("tech", "technology",
    "software, saas, ai, a.i., machine learning, developer, programmer, coder, coding, web app, mobile app, app develop*, cloud comput*, data scien*, data engineer*, data analy*, data cent*, tech startup, api, fintech, web3, crypto, blockchain, robot*, devops, tech, technology, cyber*, it support, hardware, semiconductor*, product manager, product lead, product owner, cto, backend, frontend, full stack, computer*",
    [["Cobalt", "#2f55e0", "#7fd1ff"], ["Teal", "#0f8b8d", "#ffb86b"], ["Indigo", "#5147d9", "#9fd8ff"], ["Signal Green", "#1f9d6b", "#a8e6cf"], ["Ember", "#e0562b", "#ffd08a"]],
    [["swiss", "monogram"], ["engineer", "glow"], ["poster", "titanium", "studio"]], ["slim", "notched"]),
  f("engineering", "engineering and construction",
    "engineer*, structural, mechanical, construction, contractor, builder, bricklay*, stonemason*, masonry, scaffold*, tiler, surveyor, solar, wind power, manufactur*, aerospace, aviation, drone, maritime, automotive, automobile, motor, mechanic, electrician*, electrical, plumb*, hvac, heating engineer, weld*, logistics, freight, shipping, transport*, valve, sealing, machinery, metal fabricat*, roofer*, roofing, export*, locksmith, handyman, glazier, plaster*, taxi, chauffeur, courier, haulage",
    [["Steel Blue", "#2f5d8a", "#c9a15a"], ["Safety Orange", "#c4531c", "#5a6b78"], ["Graphite Teal", "#27565c", "#c8a063"], ["Signal Red", "#a8322c", "#6d7780"], ["Bridge Green", "#2f6a52", "#c7a566"]],
    [["swiss", "heritage"], ["engineer", "studio"], ["titanium", "monogram"]], ["notched", "slim"]),
  f("architecture", "architecture and interiors",
    "architect*, interior*, furniture, decor, décor, upholster*, joiner*, cabinet mak*, cabinetmak*, urban plann*, kitchen fitter",
    [["Clay", "#9c5a3c", "#8a8f86"], ["Deep Green", "#2d4f42", "#b89968"], ["Concrete Blue", "#4a6172", "#c2a27a"], ["Blue Slate", "#2c4a66", "#d0a36a"], ["Oxide", "#7a3b2e", "#a9a293"]],
    [["editorial", "marble"], ["studio", "swiss"], ["blueprint", "monogram"]], ["notched", "square"]),
  f("luxury", "luxury and hospitality",
    "luxur*, jewel*, goldsmith, silversmith, watch dealer, wristwatch*, watchmak*, horolog*, hotel*, hospitality, resort, concierge, yacht*, realestate, realtor, realty, property, properties, estate agent, penthouse, tailor, tailoring, fine dining, antique dealer",
    [["Champagne", "#b8955a", "#7d6a48"], ["Emerald", "#1f5a46", "#c6a566"], ["Oxblood", "#6a1f2b", "#c9a37a"], ["Midnight", "#24344f", "#c5a46a"], ["Bronze", "#8f6540", "#cdb08a"]],
    [["noir-luxe", "marble"], ["editorial", "studio"], ["monogram", "titanium"]], ["slim", "portrait"]),
  f("children", "children and early years",
    "kindergarten*, preschool*, pre-school*, nursery, childcare, childmind*, child minder, nanny, babysit*, daycare, kids, children*, toddler*, playgroup*, early years, montessori, primary school, elementary",
    [["Sunflower", "#d98a0b", "#2f7fb5"], ["Sky", "#2a7fbe", "#f6b93b"], ["Leaf", "#2f8f57", "#f7a93b"], ["Watermelon", "#dd5548", "#2f9c95"], ["Blueberry", "#5a5fc7", "#ffb545"]],
    [["badge", "calm"], ["craft", "studio"], ["poster", "studio"]], ["square"]),
  f("fitness", "sport and fitness",
    "fitness, gym, boxing, boxer, kickbox*, crossfit, strength coach, strength training, weightlift*, bodybuild*, athlet*, sports coach, football, soccer, rugby, tennis, basketball, cricket coach, martial art*, karate, judo, jiu jitsu, running coach, workout*",
    [["Corner Red", "#c4302b", "#f0c04a"], ["Track Blue", "#1f4fb8", "#ffc93c"], ["Graphite", "#2a2e35", "#ff7a3d"], ["Court Green", "#17694a", "#f2c84b"], ["Clay Court", "#b9502c", "#23303f"]],
    [["swiss", "studio"], ["studio", "poster"], ["poster", "monogram"]], ["square"]),
  f("barber", "barbering",
    "barber*, hot towel, wet shave, razor shave, straight razor",
    [["Barber Red", "#a32b2a", "#24406b"], ["Bottle Green", "#1f4638", "#c9a765"], ["Navy", "#1f3b5c", "#c8463a"], ["Shop Black", "#1f1d1b", "#c9a56a"]],
    [["craft", "heritage"], ["studio", "swiss"], ["poster", "monogram"]], ["square"]),
  // The other half of music: what is played by hand or sung, against what is played in clubs (events).
  f("acoustic", "music",
    "music*, violin*, viola, violist, cello, cellist, double bass, pian*, organist, harpist, flute, flutist, flautist, clarinet*, oboe*, saxophon*, trumpet*, guitar*, choir*, choral, orchestra, orchestral, chamber music, string quartet, classical music, opera, operatic, opera singer, soprano, tenor, recital, symphon*, composer, jazz, folk, singer, songwriter, vocalist, concert, band, drummer",
    [["Rosewood", "#6b2f2a", "#cfa566"], ["Midnight", "#1f2f4a", "#c9a86a"], ["Velvet Green", "#25473a", "#cfae70"], ["Spruce", "#a5662f", "#2c3a42"], ["Concert Black", "#1d1c1e", "#c8a878"]],
    [["editorial", "heritage"], ["swiss", "studio"], ["monogram", "noir-luxe"]], ["slim"]),
  f("education", "education and community",
    "teacher, teaching, tutor*, school, education*, student, undergraduate, professor, lecturer, academic, academy, universit*, coach, coaching, corporate trainer, mentor*, charity, charities, fundrais*, nonprofit, non-profit, ngo, community work*, community centre, community project*, youth work*, social worker, librar*",
    [["Ink Blue", "#2f5d8c", "#e6a45c"], ["Moss", "#4f7a4c", "#e2b25a"], ["Brick", "#b0533b", "#6f97a3"], ["Teal", "#25797c", "#efb06a"], ["Plum", "#6b4a80", "#e5ad86"]],
    [["heritage", "swiss"], ["studio", "calm"], ["craft", "monogram"]], ["square"]),
  f("science", "science and research",
    "scientist, science, biolog*, microbiolog*, researcher, scientific, clinical research, chemistry, physicist, physics, geolog*, oceanograph*, astronom*, genetic*, laborator*, climate scien*, climate research*, ecologist, archaeolog*, anthropolog*, statistician, neuroscien*",
    [["Deep Ink", "#1d4e74", "#e39a5c"], ["Lab Green", "#1f7a5c", "#e3b65b"], ["Cobalt Glass", "#2c5fa8", "#f0b264"], ["Beetroot", "#7d2f55", "#e8a98a"], ["Mineral", "#2d6b75", "#dfa25f"]],
    [["swiss", "heritage"], ["studio", "engineer"], ["contour", "monogram"]], ["square"]),
  f("nature", "nature and outdoors",
    "garden*, landscap*, farm*, botanic*, organic farm*, ecolog*, sustainab*, forester, forestry, outdoor*, conservationist, nature reserve, nature guide, vineyard, beekeep*, hiking, mountain guide, surf, surfing, surfer, travel*, tour guide",
    [["Fern", "#3f6e45", "#d5a354"], ["Moss", "#5f7038", "#c98a4b"], ["River", "#2f6f7a", "#dcb16a"], ["Bark", "#75503a", "#9db07a"], ["Sun Clay", "#b9643a", "#7f9560"]],
    [["craft", "editorial"], ["calm", "studio"], ["contour", "monogram"]], ["square", "portrait"]),
  f("business", "business and consulting",
    "consult*, advis*, strateg*, manager, management, marketing, sales, recruit*, hr, human resources, translator, interpreter, journalist, reporter, editor, writer, author, cleaner, cleaning, caretaker, security guard, founder, co-founder, ceo, coo, cfo, director, partner, analyst, broker, agent, executive, operations, entrepreneur, freelance*, assistant, secretary",
    [["Petrol", "#1d5560", "#d19a5b"], ["Royal Blue", "#2a4fa3", "#e0a458"], ["Aubergine", "#573055", "#c9a07a"], ["Racing Green", "#24523f", "#cfa963"], ["Rust", "#a84f2c", "#53707c"]],
    [["editorial", "heritage"], ["swiss", "studio"], ["monogram", "studio"]], ["slim"]),
];

/** Nothing known about the trade: quiet, widely suitable choices. */
export const GENERAL: Field = f("general", "everyday business", "\u0000",
  [["Petrol", "#1d5560", "#d19a5b"], ["Ink Blue", "#2b4a7d", "#d8a566"], ["Terracotta", "#a9553a", "#6d8a86"], ["Forest", "#2a5a45", "#d2ab6a"], ["Plum", "#643d60", "#d3a386"]],
  [["editorial", "heritage"], ["studio", "swiss"], ["monogram", "poster"]], []);

/** How a trade likes its card built, best first. */
export const STRUCTURE: Record<string, LayoutId[]> = {
  "legal-finance": ["frame", "ledger", "stacked"],
  health: ["band", "badge", "centered", "split"],
  photo: ["headline", "classic", "monogram"],
  beauty: ["frame", "split", "centered"],
  food: ["split", "stacked", "band"],
  events: ["headline", "stacked", "split"],
  fitness: ["headline", "split", "stacked"],
  barber: ["split", "headline", "frame"],
  acoustic: ["headline", "frame", "split"],
  creative: ["headline", "split", "stacked"],
  tech: ["stacked", "headline", "ledger"],
  engineering: ["ledger", "band", "classic"],
  architecture: ["ledger", "stacked", "headline"],
  luxury: ["frame", "monogram", "stacked"],
  children: ["badge", "band", "split"],
  education: ["band", "stacked", "split"],
  science: ["ledger", "stacked", "band"],
  nature: ["band", "split", "stacked"],
  business: ["stacked", "ledger", "split"],
  general: ["headline", "frame", "split"],
};

/** What would look wrong on this trade's card, next to the typefaces that look right. */
export interface Taste {
  /** Best first. */
  faces: TypographyId[];
  notFaces: TypographyId[];
  notRecipes: string[];
  /** Clear colours only: browns and near-blacks look dirty or stern here. */
  clear?: boolean;
}

export const TASTE: Record<string, Taste> = {
  "legal-finance": { faces: ["classic-serif", "swiss", "luxe"], notFaces: ["avant", "futurist", "engineer", "technical", "soft-serif"], notRecipes: ["titanium", "engineer", "blueprint"] },
  health: { faces: ["modern-humanist", "soft-serif", "geometric"], notFaces: ["avant", "futurist", "engineer", "technical", "luxe", "editorial"], notRecipes: ["titanium", "noir-luxe", "poster", "engineer", "marble", "blueprint", "aurora"], clear: true },
  photo: { faces: ["editorial", "luxe", "classic-serif"], notFaces: ["engineer", "futurist"], notRecipes: ["engineer", "blueprint", "badge"] },
  beauty: { faces: ["editorial", "luxe", "soft-serif"], notFaces: ["engineer", "technical", "futurist"], notRecipes: ["titanium", "engineer", "blueprint", "aurora"] },
  food: { faces: ["soft-serif", "editorial", "classic-serif"], notFaces: ["luxe", "avant", "engineer", "technical", "futurist"], notRecipes: ["titanium", "engineer", "blueprint", "aurora"] },
  events: { faces: ["avant", "futurist", "geometric"], notFaces: ["classic-serif", "luxe", "editorial", "soft-serif"], notRecipes: ["heritage", "marble", "calm", "titanium"] },
  fitness: { faces: ["geometric", "avant", "swiss"], notFaces: ["classic-serif", "luxe", "editorial", "soft-serif", "engineer"], notRecipes: ["heritage", "pearl", "calm", "marble", "craft", "blueprint", "noir-luxe"] },
  barber: { faces: ["soft-serif", "classic-serif", "swiss"], notFaces: ["futurist", "engineer", "technical", "luxe"], notRecipes: ["aurora", "glow", "titanium", "engineer", "blueprint", "calm", "pearl"] },
  acoustic: { faces: ["classic-serif", "editorial", "luxe"], notFaces: ["futurist", "engineer", "technical", "avant"], notRecipes: ["aurora", "glow", "titanium", "engineer", "blueprint", "badge"] },
  creative: { faces: ["geometric", "avant", "swiss"], notFaces: ["engineer", "classic-serif"], notRecipes: ["heritage", "titanium", "marble"] },
  tech: { faces: ["swiss", "geometric", "technical"], notFaces: ["classic-serif", "luxe", "soft-serif", "editorial"], notRecipes: ["heritage", "pearl", "craft", "noir-luxe", "marble"] },
  engineering: { faces: ["swiss", "technical", "geometric"], notFaces: ["editorial", "luxe", "soft-serif", "classic-serif", "futurist"], notRecipes: ["noir-luxe", "pearl", "marble", "aurora", "craft"] },
  architecture: { faces: ["editorial", "geometric", "classic-serif"], notFaces: ["futurist", "engineer"], notRecipes: ["aurora", "badge", "pearl"] },
  luxury: { faces: ["luxe", "classic-serif", "editorial"], notFaces: ["engineer", "technical", "futurist", "avant"], notRecipes: ["engineer", "poster", "badge", "craft"] },
  children: { faces: ["modern-humanist", "soft-serif", "geometric"], notFaces: ["editorial", "luxe", "classic-serif", "engineer", "technical", "avant", "swiss"], notRecipes: ["noir-luxe", "heritage", "marble", "titanium", "engineer", "blueprint", "monogram", "editorial", "aurora"], clear: true },
  education: { faces: ["soft-serif", "modern-humanist", "classic-serif"], notFaces: ["editorial", "luxe", "engineer", "futurist"], notRecipes: ["noir-luxe", "titanium", "aurora", "engineer"] },
  science: { faces: ["swiss", "geometric", "technical"], notFaces: ["editorial", "luxe", "avant", "futurist", "classic-serif", "soft-serif"], notRecipes: ["noir-luxe", "titanium", "pearl", "marble", "craft"] },
  nature: { faces: ["soft-serif", "modern-humanist", "geometric"], notFaces: ["luxe", "engineer", "futurist", "technical"], notRecipes: ["titanium", "noir-luxe", "engineer", "aurora", "marble"] },
  business: { faces: ["classic-serif", "swiss", "editorial"], notFaces: ["futurist", "avant", "engineer"], notRecipes: ["aurora", "poster"] },
  general: { faces: ["editorial", "classic-serif", "swiss"], notFaces: ["futurist", "engineer"], notRecipes: ["aurora"] },
};
export const tasteOf = (field: Field): Taste => TASTE[field.id] ?? TASTE.general;

/** What every drawing shows and whom it is for: the model picks one from these lines. */
export const MOTIF_LINES: Record<Exclude<MotifId, "logo">, string> = {
  stems: "wild flower stems; florists, botanical art, weddings", leaf: "a big leafy branch; gardens, plants, herbal", bloom: "a flower cropped close; beauty, florists", petals: "overlapping round petals; massage, therapy, gentle care", grapes: "a bunch of grapes; wine", vineyard: "rows of vines on a sunny hill; wine growers", wheat: "ears of wheat; bakers, mills, farms, beer", hills: "hills under a sun; farms, walking, countryside", timber: "tree rings; carpenters, timber, tree surgeons only",
  sunrise: "a sun with bold rays; bakers, breakfast, farms", beans: "coffee beans; coffee", loaf: "a scored round loaf; bakers", paw: "paw prints; vets, pets, animals", cutouts: "sun, cloud and tulip in cut paper; small children", rainbow: "wide concentric arcs; children, or a playful studio",
  horizon: "the sun on a calm sea; yoga, seaside, sailing, travel", waves: "layered waves; sea, surfing, water", coral: "branching coral; reefs, diving, marine research", ripple: "nested circles spreading like water; calm care, dentists", contours: "map contour lines; surveyors, mountains, geology only",
  arches: "nested archways; interiors, hotels, old buildings", plan: "an architect's floor plan; architects", planes: "concrete planes in light; builders, architects", gables: "a row of houses with lit windows; homes, estate agents, roofers", viaduct: "a stone viaduct; structural and civil engineers", bridge: "a cable bridge; bridge engineers",
  plug: "a plug and its cable; electricians", bolt: "a lightning bolt; electricity, energy", pipes: "parallel pipes in a bend; plumbers, heating", wheel: "a wire wheel; classic cars, cycles", car: "the front of a classic car; garages, drivers", stripes: "diagonal warning stripes; transport, site work, sport",
  iris: "a camera iris; photographers, film", frames: "scattered photo prints; photographers", meter: "sound level bars; audio", vinyl: "a record; DJs, record shops", waveform: "stacked sound waves; music, audio, podcasts only", sprites: "small pixel-art pictures (lantern, key, cat, potion); game makers", pixels: "stepped pixels; software", dots: "halftone dots; data, print", orbits: "orbits; physics, space",
  pole: "a striped barber's pole; barbers only", kettlebell: "a kettlebell; gyms, personal trainers, boxing", violin: "a violin body with strings; string players, classical concerts", plate: "a plate with knife and fork; chefs, restaurants, catering",
  engraving: "flowing lines as on a share certificate; money, law, notaries", rosette: "the fine rosette of a banknote; money, accounting", fan: "an art deco fan; cocktail bars, theatres", gem: "cut stone facets; jewellers", rings: "two linked rings; weddings only", weave: "woven threads; textiles, tailors",
  tiles: "a wall of geometric tiles; design and motion studios, kitchens", shapes: "cut paper shapes; design studios, teachers", quarter: "nested quarter circles; when nothing else fits",
};

interface Subject { words: RegExp; motifs: MotifId[]; colors?: FieldColor[] }
const hue = (name: string, brand: string, second: string): FieldColor => ({ name, brand, second });

/**
 * What a person works with says more than the name of the trade. The subject named most, and most
 * directly, wins (the order decides ties). Every drawing listed has a reason anybody in the trade
 * would give, best first; an empty list means the subject only has colours.
 */
const SUBJECTS: Subject[] = [
  { words: compile("yoga, meditation, pilates, breathwork, breathing, mindfulness, reiki, sound bath"), motifs: ["petals", "horizon"], colors: [hue("Sea Teal", "#1f7480", "#f0b48a"), hue("Sage", "#5f8a6c", "#f0c9a0"), hue("Dawn", "#cf7a5a", "#2f7f86")] },
  { words: compile("vet, veterinar*, pet, dog, cat, puppy, puppies, kennel*"), motifs: ["paw"], colors: [hue("Leaf", "#2f7d62", "#f0a868"), hue("Sky", "#2f78a8", "#f5b95f"), hue("Coral", "#c4573c", "#f3c79b")] },
  { words: compile("wine*, winery, wineries, winemak*, vineyard, vintner, cantina, sommelier, viticult*"), motifs: ["vineyard", "grapes"], colors: [hue("Burgundy", "#6b1f35", "#c9a45c"), hue("Vine", "#3f5a35", "#8c2f45"), hue("Clay", "#a8553a", "#5c6b3a")] },
  { words: compile("baker, bakery, bakeries, bread, sourdough, pastr*, patisserie, flour mill"), motifs: ["wheat", "sunrise", "loaf"], colors: [hue("Terracotta", "#ad4a2c", "#e8bf7a"), hue("Olive", "#646b34", "#d2963f"), hue("Crust", "#a85a26", "#e9c07c")] },
  { words: compile("marine biolog*, marine scien*, ocean*, reef, seabed, underwater, diver, diving, aquarium"), motifs: ["coral", "waves"], colors: [hue("Deep Sea", "#0d5368", "#f08a6b"), hue("Lagoon", "#0b7a80", "#f4b46a"), hue("Reef", "#c9503f", "#1c7f8c")] },
  { words: compile("sailing, sailor, surf, surfing, surfer, surfboard, yacht*, boat, boatbuild*, boatyard, harbour, harbor, fisher*, fishing, fishmonger, swimming, seaside, seaweed, sea"), motifs: ["waves", "horizon"], colors: [hue("Harbour", "#1b4f72", "#e8a15a"), hue("Lagoon", "#0b7a80", "#f4b46a")] },
  { words: compile("river, glacier*, polar, arctic, antarctic, hydrolog*, meteorolog*"), motifs: ["waves", "contours"], colors: [hue("Glacier", "#1d5f8a", "#8ec9dd"), hue("Meltwater", "#0f6c80", "#e7a86a"), hue("Polar Night", "#27406b", "#a9cfe0")] },
  { words: compile("dj, techno, house music, turntabl*, record label, record shop, vinyl"), motifs: ["vinyl", "meter"] },
  { words: compile("violin*, viola, violist, cello, cellist, double bass, string quartet, chamber music, orchestra, orchestral"), motifs: ["violin"] },
  { words: compile("music producer, record producer, audio, podcast*"), motifs: ["meter", "waveform"] },
  { words: compile("music*, singer, songwriter, concert, guitar*, pian*, composer, choir*, jazz"), motifs: ["waveform"] },
  { words: compile("barber*, razor shave, hot towel"), motifs: ["pole"] },
  { words: compile("fitness, gym, boxing, boxer, kickbox*, crossfit, strength coach, strength training, weightlift*, bodybuild*"), motifs: ["kettlebell"], colors: [hue("Corner Red", "#c4302b", "#f0c04a"), hue("Graphite", "#2a2e35", "#ff7a3d"), hue("Clay Court", "#b9502c", "#23303f")] },
  { words: compile("football, soccer, rugby, tennis, basketball, athlet*, running coach"), motifs: ["stripes"] },
  { words: compile("chef, restaurant*, caterer, catering, bistro, cook, fine dining"), motifs: ["plate"] },
  { words: compile("gaming, game develop*, game design*, video game*, games studio, pixel art, arcade, esport*"), motifs: ["sprites"], colors: [hue("Dusk", "#3d3178", "#ffb84d"), hue("Moss", "#22604a", "#ffcf66"), hue("Ember", "#c4472e", "#ffd27a")] },
  { words: compile("coffee, roaster*, barista, espresso, cafe, café"), motifs: ["beans", "sunrise"] },
  { words: compile("plumb*, heating engineer, boiler, blocked drain, drainage, hvac, pipework, pipefitter, gas engineer"), motifs: ["pipes"] },
  { words: compile("electrician*, electrical, solar, wiring, rewir*, wind power, power station, power grid, renewable energy"), motifs: ["plug", "bolt"], colors: [hue("Hazard Yellow", "#f2b705", "#1a1b1e"), hue("Night Current", "#1d2b45", "#f5c518"), hue("Safety Orange", "#c94f12", "#f7c948")] },
  { words: compile("car, motorcycle*, mechanic, tyre, tire shop, automobile, automotive"), motifs: ["car", "wheel"], colors: [hue("Workshop Orange", "#c4531c", "#2b2e33"), hue("Racing Green", "#1f4d3a", "#d8b26a"), hue("Racing Red", "#a5242a", "#e5cfa8")] },
  { words: compile("taxi, chauffeur, limousine"), motifs: ["car"] },
  { words: compile("bicycle*, bike*, cycling, cyclist"), motifs: ["wheel"] },
  { words: compile("structural, civil engineer*, bridge engineer*, bridge design*, tunnel, viaduct"), motifs: ["viaduct", "bridge"] },
  { words: compile("timber, woodwork*, woodturn*, carpent*, joiner*, cabinet mak*, cabinetmak*, sawmill, tree surgeon, arborist"), motifs: ["timber"] },
  { words: compile("roofer*, roofing, realestate, realtor, realty, property, properties, estate agent, letting agent, home builder*, decorating contractor"), motifs: ["gables"], colors: [hue("Terracotta", "#b9502c", "#f0c27a"), hue("Deep Teal", "#1f5a66", "#f0a85a"), hue("Evening Blue", "#27466b", "#f3b85f")] },
  { words: compile("architect*"), motifs: ["plan", "planes"] },
  { words: compile("interior*, furniture, homeware*"), motifs: ["arches"] },
  { words: compile("construction, builder, building site, surveyor, bricklay*, stonemason*, masonry"), motifs: ["planes", "plan"] },
  { words: compile("tattoo*"), motifs: [], colors: [hue("Ink", "#1f2a26", "#7d9a83"), hue("Black Fern", "#22382e", "#a9b98f"), hue("Bone and Ink", "#17181a", "#c9b79a")] },
  { words: compile("florist*, flower*, floral, bouquet*, botanic*"), motifs: ["stems", "bloom"] },
  { words: compile("garden*, landscap*, houseplant, native plant, herbal*, forester, forestry"), motifs: ["leaf", "stems"], colors: [hue("Fern", "#3f6e45", "#d5a354"), hue("Moss", "#5f7038", "#c98a4b"), hue("Ivy", "#24544a", "#d9a866")] },
  { words: compile("farm*, orchard, beekeep*"), motifs: ["hills", "wheat"] },
  { words: compile("jewel*, goldsmith, silversmith, gemstone, gemmolog*"), motifs: ["gem"] },
  { words: compile("photo, photograph*, photojournal*, cinematograph*, videograph*, camera"), motifs: ["iris", "frames"] },
  { words: compile("wedding*, bridal, celebrant"), motifs: ["stems", "rings", "bloom"] },
  { words: compile("textile*, weaver, handweav*, handwoven, knitwear, tailor, tailoring, upholster*, fashion, couture, dressmak*, carpet maker, rug maker"), motifs: ["weave"] },
  { words: compile("geolog*, cartograph*, land survey*, topographic, geographer"), motifs: ["contours"] },
  { words: compile("mountain guide, mountaineer*, hiking, expedition*"), motifs: ["contours", "hills"] },
  { words: compile("spacecraft, astronom*, astrophys*, satellite*, aerospace, physicist, physics"), motifs: ["orbits"] },
  { words: compile("dentist*, dental, orthodont*"), motifs: ["ripple"] },
  { words: compile("massage, therap*, psychotherap*, counsellor, counselor, counselling, counseling, psycholog*, midwife, midwives, doula, spa"), motifs: ["petals", "ripple"] },
  { words: compile("bank, banker, banking, wealth manage*, wealth advis*, private capital, asset manage*, financial advis*, investment advis*"), motifs: ["engraving", "rosette"], colors: [hue("Navy", "#1f3a5f", "#b59a66"), hue("Forest", "#1f4536", "#b7a067"), hue("Petrol", "#1c4a52", "#b39a6a")] },
  { words: compile("accountan*, accounting, bookkeep*, audit, auditing, auditor, tax"), motifs: ["rosette", "engraving"] },
  { words: compile("theatre, theater, actor, actress, cocktail bar, bartender"), motifs: ["fan"] },
  { words: compile("tiler, kitchen fitter"), motifs: ["tiles"] },
  { words: compile("logistics, freight, shipping, transport*, courier, haulage"), motifs: ["stripes"] },
  { words: compile("data scien*, data engineer*, data analy*, analytics, machine learning, ai, software, developer, programmer, cloud comput*"), motifs: ["pixels", "dots"] },
  { words: compile("cleaning, cleaner, housekeep*, laundry, window cleaner"), motifs: [], colors: [hue("Fresh Green", "#2f7d55", "#e9c46a"), hue("Clear Blue", "#2a74a8", "#8fd0c0"), hue("Aqua", "#1c7a80", "#f0c07a")] },
  { words: compile("eco friendly, sustainab*, zero waste, recycl*, compost*"), motifs: ["leaf"], colors: [hue("Fern", "#3f6e45", "#d5a354"), hue("Ivy", "#24544a", "#d9a866"), hue("River", "#2f6f7a", "#dcb16a")] },
];

/** Drawings of a trade when nothing more particular is said. */
const FIELD_MOTIFS: Record<string, MotifId[]> = {
  "legal-finance": ["engraving"], health: ["ripple", "petals"], photo: ["iris", "frames"], beauty: ["petals", "bloom"], food: ["quarter", "shapes"], events: ["shapes", "tiles"],
  fitness: ["stripes"], barber: ["pole"], acoustic: ["waveform"],
  creative: ["tiles", "rainbow", "shapes"], tech: ["pixels", "dots"], engineering: ["stripes"], architecture: ["plan", "arches"], luxury: ["arches", "quarter"], children: ["cutouts", "rainbow"],
  education: ["shapes", "tiles"], science: ["dots", "quarter"], nature: ["hills", "leaf"], business: ["quarter", "rainbow"], general: ["quarter", "rainbow"],
};

/** Subjects named in the texts with their scores, most and most directly named first. */
function subjectsIn(texts: Array<[string, number]>): Array<{ x: Subject; score: number }> {
  return SUBJECTS.map((x, i) => ({ x, i, score: texts.reduce((n, [t, weight]) => n + Math.min(2, hits(x.words, t)) * weight, 0) }))
    .filter((q) => q.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
}

/** From this score on a subject is certain: it is in the job title, or named twice in the person's own words. */
const CERTAIN = 4;

/** A plate between knife and fork is no picture of these tables. */
const CUISINE = compile("japanese, sushi, omakase, ramen, izakaya, chinese, dim sum, cantonese, sichuan, korean, thai, vietnamese, indian, tandoor*, curry, nepalese, sri lankan, malaysian, indonesian, filipino, burmese, asian, persian, iranian, lebanese, turkish, syrian, israeli, moroccan, tunisian, ethiopian, eritrean, african, mexican, taco, taqueria, peruvian, brazilian, argentin*, caribbean, jamaican, cajun, italian, pizza, pizzeria, french, spanish, tapas, greek, portuguese, german, polish, georgian, russian, nordic, scandinavian, mediterranean, middle eastern");

/** Drawings that belong to this person, best first; none when only type will do. Children's work keeps its own, whatever it is about. */
export function motifsFor(brief: Brief): MotifId[] {
  const own = FIELD_MOTIFS[brief.field.id] ?? FIELD_MOTIFS.general;
  if (brief.field.id === "children") return own;
  const found = brief.subjects.find((x) => x.motifs.length)?.motifs;
  if (brief.cuisine && found?.includes("plate")) return [];
  // A subject without a drawing of its own says that the trade's usual ones do not suit it either.
  return found ?? (brief.subjects.length ? FIELD_MOTIFS.general : own);
}

/** Colours of the main subject when it has its own, else those of the trade. */
export const colorsFor = (brief: Brief): FieldColor[] => brief.subjects[0]?.colors ?? brief.field.colors;

const CALL_OUT = compile("24 hour, 24h, 24/7, 24-7, emergency, emergencies, call-out, callout, call out, on call, on-call, breakdown, roadside, towing, tow truck, locksmith, plumb*, electrician, boiler*, drain*, glazier, pest control, taxi, cab, chauffeur, courier, midwife, doula");
/** Trades people phone rather than write to: the number leads. */
export function leadContact(req: GenerateRequest): "phone" | undefined {
  if (!req.content?.phone?.trim()) return undefined;
  return hits(CALL_OUT, `${req.content.title ?? ""} ${req.description ?? ""} ${req.content.company ?? ""}`) > 0 ? "phone" : undefined;
}

export interface Vibe {
  bold: boolean;
  soft: boolean;
  formal: boolean;
  refined: boolean;
  dark: boolean;
  minimal: boolean;
  warm: boolean;
}

const VIBES: Record<keyof Vibe, RegExp> = {
  bold: compile("bold, playful, colourful, colorful, vibrant, vivid, loud, fun, energetic, high energy, funky, quirky, expressive, striking, eye-catching, neon, punchy"),
  soft: compile("calm*, soft, softly, light and airy, airy, bright, friendly, gentle, natural, pastel, approachable, soothing, welcoming, delicate, peaceful"),
  formal: compile("conservative, traditional, reliable, formal, serious, trust*, established, professional, corporate, dependable"),
  refined: compile("luxur*, elegant, premium, refined, timeless, classy, sophisticated, exclusive, high-end, upscale"),
  dark: compile("dark, moody, edgy, noir, all black, jet black, gothic, mysterious"),
  minimal: compile("minimal*, clean design, clean look, clean and simple, clean and modern, simple, understated, discreet, uncluttered, pared-back"),
  warm: compile("warm*, homemade, home-made, earthy, rustic, cosy, cozy, homely, organic, autumn*"),
};

export interface Brief {
  /** Best match first; always at least one. */
  fields: Field[];
  field: Field;
  vibe: Vibe;
  /** What the work is about, most directly named first (SUBJECTS). */
  subjects: Subject[];
  /** All drawings that fit a trade the person's own words name for certain, else null. */
  trade: MotifId[] | null;
  /** The food has a country or a table culture of its own. */
  cuisine: boolean;
}

/** The model's own reading of the brief: it knows trades and languages our word lists do not. */
export interface Reading {
  /** The work in a few plain English words. */
  subject?: string;
  feel?: string[];
  lead?: "phone" | "email" | "website";
}

const HOMES = compile("realestate, realtor, realty, property, properties, estate agent");

/** On a website these name the product; in a person's own words they are idioms more often than not. */
const SITE_TECH = compile("platform, app, digital, data, cloud, startup, api, online tools, agents, product development");

/** Trades whose clients come from everywhere: a farm or a boatyard in their brief is a client, not the work. */
const OWN_SUBJECT = new Set(["legal-finance", "health", "photo", "beauty", "food", "tech", "fitness", "barber", "acoustic"]);
/** The same for business titles that name a profession rather than a rank. */
const PROFESSION = compile("consult*, advis*, recruit*, marketing, hr, human resources, analyst, translator, interpreter, journalist, reporter, writer, author, assistant, secretary, cleaner, security guard");

/** Read the request: the job title counts most, then the person's own words, the website's description least. */
export function readBrief(req: GenerateRequest, site: SiteContext | null, reading?: Reading): Brief {
  const clean = (s: string | undefined) => REWRITES.reduce((t, [re, to]) => t.replace(re, to), ` ${s ?? ""} `);
  const sources: Array<[string, number]> = [
    [clean(req.content?.title), 5],
    [clean(req.description), 2],
    // Often a surname (Baker, Mason) or a pretty word.
    [clean(req.content?.company), 1],
    [clean(reading?.subject), 2],
    [clean(`${site?.siteName ?? ""} ${site?.title ?? ""} ${site?.description ?? ""}`), 1],
  ];
  const title = sources[0][0], profession = hits(PROFESSION, title) > 0;
  // Job titles such as "founder" or "manager" say nothing about the trade: they only win alone.
  const scored = FIELDS.map((fd, i) => ({ fd, i, score: (sources.reduce((a, [t, w]) => a + Math.min(2, hits(fd.words, t)) * w, 0) + (fd.id === "tech" ? hits(SITE_TECH, sources[4][0]) : 0)) * (fd.id === "business" && !profession ? 0.06 : 1) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const fields = scored.length ? scored.map((x) => x.fd) : [GENERAL];
  // Teaching or drawing for small children is children's work, however often the other trade is named.
  const small = fields.findIndex((x) => x.id === "children");
  if (small > 0 && ["creative", "education"].includes(fields[0].id)) fields.unshift(...fields.splice(small, 1));
  // Selling family homes is no luxury trade unless the brief says so.
  if (fields[0].id === "luxury" && !hits(VIBES.refined, req.description ?? "") && sources.slice(0, 4).some(([t]) => hits(HOMES, t))) fields.unshift(FIELDS.find((x) => x.id === "business")!);
  const vibe = Object.fromEntries(Object.entries(VIBES).map(([k, re]) => [k, hits(re, req.description ?? "") > 0])) as unknown as Vibe;
  // The model may name the mood only when the person did not.
  if (!Object.values(vibe).some(Boolean)) for (const k of reading?.feel ?? []) if (k in vibe) vibe[k as keyof Vibe] = true;
  // "Calm and trustworthy" asks for a kind card, not a stiff one.
  if (vibe.soft || vibe.bold) vibe.formal = false;
  // The website speaks for the company, so it only counts when the person said nothing about the work.
  // A title that names a trade is not overruled by what its clients do.
  const settled = (OWN_SUBJECT.has(fields[0].id) && hits(fields[0].words, title) > 0) || (fields[0].id === "business" && profession);
  const named = subjectsIn(settled ? [sources[0], sources[3]] : sources.slice(0, 4));
  const own = subjectsIn(settled ? [sources[0]] : sources.slice(0, 3));
  const sure = own.filter((q) => q.score >= CERTAIN && q.score === own[0].score).flatMap((q) => q.x.motifs);
  return {
    fields, field: fields[0], vibe,
    subjects: (named.length || settled ? named : subjectsIn([sources[4]])).map((q) => q.x),
    trade: sure.length && fields[0].id !== "children" ? sure : null,
    cuisine: sources.slice(0, 4).some(([t]) => hits(CUISINE, t) > 0),
  };
}

/* ---------------------------------- colour --------------------------------- */

/** Acid yellow-greens and full-strength neons: only for people who asked for loud. */
export function isNeon(hex: string): boolean {
  const { h, s, l } = hexToHsl(hex);
  return s > 0.85 && l > 0.42 && l < 0.75 && ((h > 62 && h < 185) || l > 0.55);
}

/** Bring a freely chosen colour in line with the trade. Known brand colours are never passed here. */
export function temper(hex: string, brief: Brief): string {
  const { h, s, l } = hexToHsl(hex);
  // Mud: a brown or a drab dark tone where people expect something fresh.
  if (tasteOf(brief.field).clear && !brief.vibe.dark && ((h >= 8 && h <= 58 && l < 0.46) || s < 0.32 || l < 0.26)) return hslToHex({ h, s: Math.max(s, 0.6), l: h >= 8 && h <= 58 ? 0.52 : Math.max(l, 0.4) });
  if (brief.field.conservative || brief.vibe.formal) return s > 0.6 || l > 0.45 ? hslToHex({ h: h > 40 && h < 75 ? 38 : h, s: Math.min(s, 0.5), l: Math.min(l, 0.32) }) : hex;
  if (isNeon(hex) && !brief.vibe.bold && !["events", "creative"].includes(brief.field.id)) return hslToHex({ h, s: 0.55, l: Math.min(l, 0.38) });
  return hex;
}

const COLOUR_WORDS: Record<string, string> = {
  red: "#c2272d", crimson: "#a51c30", burgundy: "#6d1f33", maroon: "#6d1f33", coral: "#e8604c", terracotta: "#b5532f", orange: "#d9641e", amber: "#d98e04", yellow: "#e8b923", gold: "#b8923f",
  olive: "#66702f", green: "#2f7d4f", emerald: "#0f7a55", mint: "#7cc7a8", teal: "#1f7a7a", turquoise: "#1f9e9e", blue: "#2456b8", navy: "#1d2f5c", indigo: "#3f3d9e", purple: "#6b3fa0", violet: "#6b3fa0", lavender: "#9b8bc9", pink: "#d4568a", magenta: "#b5207a", brown: "#7a4e2d",
};
const NAMED = `(${Object.keys(COLOUR_WORDS).join("|")})`;
/** A colour named as a colour: "in navy", "with blue accents", "colours: green and gold"; not "green energy" or "Red Hook". */
const ASKS = [
  new RegExp(`\\b(?:in|use|using|with|prefer|want|love)\\s+(?:(?:a|an|some|deep|dark|light|bright|pale|soft|warm)\\s+)*${NAMED}(?=\\s*(?:[.,;!]|$|(?:and|or|please)\\b))`, "gi"),
  new RegExp(`\\b${NAMED}(?=(?:\\s*(?:,|and|&|or)\\s*\\w+)?\\s+(?:colou?rs?|palette|theme|tones?|accents?|background|details|cards?)\\b)`, "gi"),
  new RegExp(`\\b(?:colou?rs?|palette)\\s*(?:is|are|:|of)?\\s*(?:\\w+\\s*(?:,|and|&)\\s*)?${NAMED}\\b`, "gi"),
];

/** Colours the person asks for in their own words, as hex. A custom prompt describes the look, so there every colour word counts. */
export function askedColours(req: GenerateRequest): string[] {
  const own = req.mode === "custom" ? req.customPrompt ?? "" : "", all = `${req.description ?? ""} . ${own}`, out = new Set<string>();
  for (const [text, list] of [[all, ASKS], [own, [new RegExp(`\\b${NAMED}\\b`, "gi")]]] as const) for (const re of list) for (const m of text.matchAll(re)) {
    if (!NEGATED.test(text.slice(Math.max(0, m.index - 24), m.index)) && !/^(?:no|without)\b/i.test(m[0])) out.add(COLOUR_WORDS[m[1].toLowerCase()]);
  }
  for (const m of all.matchAll(/#[0-9a-f]{6}\b/gi)) if (!isNeutral(m[0])) out.add(m[0].toLowerCase());
  return [...out];
}

/* ---------------------------------- formats -------------------------------- */

export interface FormatChoice {
  format: FormatId;
  orientation: "landscape" | "portrait";
  /** The shape it stands for, or null for an everyday size. */
  shape: Shape | null;
}

const US_PHONE = /^\s*(\+?1[\s.(-]|\()/;

/** North American cards are 3.5 × 2 in; everyone else expects 85 × 55 mm. */
function standardFormat(req: GenerateRequest, soft: boolean): FormatId {
  if (soft) return "credit";
  return US_PHONE.test(req.content?.phone ?? "") ? "us-standard" : "eu-standard";
}

const SHAPE_FORMAT: Record<Shape, FormatId> = { square: "square", notched: "notched", ticket: "ticket", slim: "slim", portrait: "credit" };

/**
 * Formats a design may use. Everyday sizes always; one unconventional shape only where the trade
 * calls for it. The user's own choice replaces the list. Whether the content fits is checked on
 * the finished layout (fit.ts), not guessed here.
 */
export function allowedFormats(req: GenerateRequest, brief: Brief, opts: { soft: boolean; shapes: boolean; corners?: "sharp" | "soft" | "round" }): FormatChoice[] {
  const p = req.preferences ?? {};
  const orientation = p.orientation ?? "landscape";
  if (p.format && p.format !== "custom") return [{ format: p.format, orientation, shape: null }];
  const out: FormatChoice[] = [{ format: standardFormat(req, opts.soft), orientation, shape: null }];
  if (!opts.shapes || (brief.field.conservative && brief.vibe.formal)) return out;
  for (const shape of brief.field.shapes) {
    // Cut corners contradict a brand whose every button is rounded.
    if (shape === "notched" && opts.corners && opts.corners !== "sharp") continue;
    if (p.orientation && (shape === "portrait" || p.orientation === "portrait")) continue;
    out.push({ format: SHAPE_FORMAT[shape], orientation: shape === "portrait" ? "portrait" : orientation, shape });
  }
  return out;
}

export const UNCONVENTIONAL = new Set<FormatId>(["square", "notched", "ticket", "slim", "mini", "pill", "circle"]);

/** Radius (mm) that echoes the site's buttons and cards, or undefined for shapes that have their own outline. */
export function siteRadius(corners: "sharp" | "soft" | "round" | undefined, format: FormatId): number | undefined {
  if (!corners || getFormat(format).shape !== "rect") return undefined;
  return corners === "sharp" ? 0 : corners === "soft" ? 2.5 : 3.6;
}

/* ----------------------------------- logo ---------------------------------- */

export interface LogoInfo {
  /** Tone of the mark itself, without its box if it has one. Undefined when nobody could look at the pixels. */
  tone?: "dark" | "light" | "color";
  /** The image carries its own solid box. */
  opaque?: boolean;
  /** Uploaded by the user: it stays on the card whatever happens. */
  own: boolean;
  /** A coloured tile with a light mark on it. */
  tile?: boolean;
  /** A coloured logo with black parts: they vanish on anything dark. */
  darkPart?: boolean;
  /** Colour of a coloured logo whose outline alone is enough to know it by. */
  outline?: string;
  /** One flat colour on a transparent picture: the renderer repaints it where it would not show. */
  mono?: boolean;
  /** Main colour of the logo or brand, used to judge coloured logos. */
  color?: string;
}

/** Can the logo be read when it sits directly on this colour? */
export function logoReads(logo: LogoInfo, surface: string): boolean {
  if (logo.mono) return true;
  const { s } = hexToHsl(surface);
  const lum = luminance(surface);
  // A boxed logo only disappears into a card of its own colour; anywhere else it is a sticker.
  // A dark mark means a white box; a light mark means a dark one.
  if (logo.opaque) return logo.tone === "light" ? lum < 0.012 : distance(surface, "#ffffff") < 20;
  // The tile melts into a card of its own colour and leaves the mark.
  if (logo.tile && logo.color && distance(logo.color, surface) < 60) return true;
  const pale = lum > 0.6 || (lum > 0.45 && s < 0.35);
  switch (logo.tone) {
    case "dark": return pale;
    case "light": return contrast("#f5f5f5", surface) >= 3.6;
    case "color": return logo.darkPart && !pale ? false : logo.color ? contrast(logo.color, surface) >= (pale ? 1.8 : 3) && (pale || s < 0.3 || lum < 0.05) : lum > 0.75;
    // Unknown: nearly every logo is drawn for a white page.
    default: return lum > 0.6;
  }
}

/** The colour a design puts directly behind the logo. */
export function logoSurface(spec: Pick<CardSpec, "layout" | "palette">): string {
  return spec.layout === "split" || spec.layout === "sidebar" ? spec.palette.accent : spec.palette.background;
}

/** First candidate colour the logo can be read on, or null. */
export function panelForLogo(logo: LogoInfo, candidates: Array<string | undefined | null>): string | null {
  for (const c of [...candidates, logo.tone === "light" ? "#0a0a0b" : "#ffffff"]) if (c && logoReads(logo, c)) return c;
  return null;
}
