export interface QuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface QuizSet {
  id: string;
  subject: string;
  title: string;
  paperCode: string;
  level: string;
  durationMinutes: number;
  questions: QuizQuestion[];
  isCustom?: boolean;
  createdByUid?: string;
  createdByName?: string;
  createdAt?: number;
}

export function calculateEczGrade(score: number, total: number): string {
  const pct = total > 0 ? (score / total) * 100 : 0;
  if (pct >= 75) return '1 – Distinction';
  if (pct >= 70) return '2 – Distinction';
  if (pct >= 65) return '3 – Merit';
  if (pct >= 60) return '4 – Merit';
  if (pct >= 55) return '5 – Credit';
  if (pct >= 50) return '6 – Credit';
  if (pct >= 45) return '7 – Satisfactory';
  if (pct >= 40) return '8 – Satisfactory';
  return '9 – Unsatisfactory';
}

export const ECZ_QUIZ_SETS: QuizSet[] = [
  {
    id: 'ecz-maths-4024-set1',
    subject: 'Mathematics',
    title: 'ECZ Mathematics — Algebra, Calculus, Trig & Statistics',
    paperCode: '4024/1',
    level: 'Grades 10–12 · Forms 3–6 & GCE',
    durationMinutes: 20,
    questions: [
      {
        id: 'm1',
        prompt: 'Evaluate 2x² − 3x + 5 when x = −2.',
        options: ['19', '7', '15', '3'],
        correctIndex: 0,
        explanation: 'Substitute x = −2: 2(−2)² − 3(−2) + 5 = 2(4) + 6 + 5 = 8 + 6 + 5 = 19.',
      },
      {
        id: 'm2',
        prompt: 'Factorize completely: 3a² − 12b².',
        options: ['3(a − 2b)(a + 2b)', '3(a − 4b)(a + 4b)', '(3a − 6b)(a + 2b)', '3(a − 2b)²'],
        correctIndex: 0,
        explanation: 'Factor out 3 first: 3(a² − 4b²), then apply difference of two squares: 3(a − 2b)(a + 2b).',
      },
      {
        id: 'm3',
        prompt: 'Evaluate 27^(2/3).',
        options: ['6', '9', '18', '3'],
        correctIndex: 1,
        explanation: 'Take the cube root of 27 to get 3, then square it: 3² = 9.',
      },
      {
        id: 'm4',
        prompt: 'A textbook priced at K100 is discounted by 15%. What is the new price?',
        options: ['K85', 'K90', 'K75', 'K88'],
        correctIndex: 0,
        explanation: '15% of K100 = K15. Subtracting: K100 − K15 = K85.',
      },
      {
        id: 'm5',
        prompt: 'Find the derivative dy/dx of y = 3x⁴ − 5x + 7.',
        options: ['12x³ − 5', '12x⁴ − 5', '3x³ − 5', '12x³ + 7'],
        correctIndex: 0,
        explanation: 'Differentiate term by term: d/dx(3x⁴) = 12x³, d/dx(−5x) = −5, d/dx(7) = 0.',
      },
      {
        id: 'm6',
        prompt: 'In a right-angled triangle, sin θ = 3/5 (acute θ). What is cos θ?',
        options: ['4/5', '3/4', '5/4', '2/5'],
        correctIndex: 0,
        explanation: 'By Pythagoras, adjacent = √(5² − 3²) = √16 = 4, so cos θ = adjacent / hypotenuse = 4/5.',
      },
      {
        id: 'm7',
        prompt: 'Find the mean of the dataset: 6, 8, 10, 12, 14.',
        options: ['9', '10', '11', '12'],
        correctIndex: 1,
        explanation: 'Mean = (6 + 8 + 10 + 12 + 14) / 5 = 50 / 5 = 10.',
      },
      {
        id: 'm8',
        prompt: 'Solve the inequality 5 − 2x ≤ 11.',
        options: ['x ≤ −3', 'x ≥ −3', 'x ≥ 3', 'x ≤ 8'],
        correctIndex: 1,
        explanation: 'Subtract 5: −2x ≤ 6. Divide by −2 and reverse the inequality sign: x ≥ −3.',
      },
    ],
  },
  {
    id: 'ecz-biology-5090',
    subject: 'Biology',
    title: 'Biology — Cell Biology, Genetics & Ecology',
    paperCode: '5090/1',
    level: 'Grades 10–12 · Forms 3–6 & GCE',
    durationMinutes: 15,
    questions: [
      {
        id: 'b1',
        prompt: 'Which organelle is responsible for aerobic respiration and ATP production in cells?',
        options: ['Chloroplast', 'Mitochondrion', 'Vacuole', 'Cell wall'],
        correctIndex: 1,
        explanation: 'Mitochondria release energy from glucose during aerobic respiration to produce ATP.',
      },
      {
        id: 'b2',
        prompt: 'In plant cells, which structure controls what enters and leaves the cell?',
        options: ['Cell membrane', 'Cell wall', 'Nucleus', 'Cytoplasm'],
        correctIndex: 0,
        explanation: 'The cell membrane is selectively permeable and regulates movement of substances.',
      },
      {
        id: 'b3',
        prompt: 'In genetics, if T (tall) is dominant over t (short), what fraction of offspring from Tt × Tt are tall?',
        options: ['1/4 (25%)', '1/2 (50%)', '3/4 (75%)', 'All (100%)'],
        correctIndex: 2,
        explanation: 'Tt × Tt produces TT, Tt, Tt, tt. Three out of four carry at least one dominant T allele (75% tall).',
      },
      {
        id: 'b4',
        prompt: 'In an ecosystem food chain, green plants occupy the role of:',
        options: ['Decomposers', 'Producers', 'Primary consumers', 'Secondary consumers'],
        correctIndex: 1,
        explanation: 'Green plants synthesize organic food via photosynthesis, so they are producers.',
      },
      {
        id: 'b5',
        prompt: 'Which gas is required by green plants for photosynthesis?',
        options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Methane'],
        correctIndex: 2,
        explanation: 'Plants absorb carbon dioxide and water using light energy to make glucose and oxygen.',
      },
    ],
  },
  {
    id: 'ecz-chemistry-5070',
    subject: 'Chemistry',
    title: 'Chemistry — Organic, Inorganic, Reactions & Lab Concepts',
    paperCode: '5070/1',
    level: 'Grades 10–12 · Forms 3–6 & GCE',
    durationMinutes: 15,
    questions: [
      {
        id: 'c1',
        prompt: 'Which homologous series has the general formula CₙH₂ₙ₊₂?',
        options: ['Alkenes', 'Alkanes', 'Alcohols', 'Carboxylic acids'],
        correctIndex: 1,
        explanation: 'Saturated hydrocarbons (alkanes) follow CₙH₂ₙ₊₂, e.g., methane CH₄ and ethane C₂H₆.',
      },
      {
        id: 'c2',
        prompt: 'Which gas turns damp red litmus paper blue?',
        options: ['Carbon dioxide', 'Ammonia', 'Chlorine', 'Hydrogen'],
        correctIndex: 1,
        explanation: 'Ammonia (NH₃) is an alkaline gas, so it turns damp red litmus paper blue.',
      },
      {
        id: 'c3',
        prompt: 'In the Periodic Table, elements in the same group have the same number of:',
        options: ['Protons', 'Electron shells', 'Valence (outer-shell) electrons', 'Neutrons'],
        correctIndex: 2,
        explanation: 'Group number corresponds to the number of electrons in the outermost shell.',
      },
      {
        id: 'c4',
        prompt: 'What is the pH of a neutral aqueous solution at 25 °C?',
        options: ['1', '7', '10', '14'],
        correctIndex: 1,
        explanation: 'Neutral solutions such as pure water have pH 7 (below 7 is acidic, above 7 is alkaline).',
      },
      {
        id: 'c5',
        prompt: 'Which lab separation technique separates a soluble solid from water while collecting the pure water?',
        options: ['Filtration', 'Simple distillation', 'Decanting', 'Sieving'],
        correctIndex: 1,
        explanation: 'Simple distillation evaporates and condenses the solvent so pure water is collected separately.',
      },
    ],
  },
  {
    id: 'ecz-physics-5054',
    subject: 'Physics',
    title: 'Physics — Mechanics, Electricity, Waves & Energy',
    paperCode: '5054/1',
    level: 'Grades 10–12 · Forms 3–6 & GCE',
    durationMinutes: 15,
    questions: [
      {
        id: 'p1',
        prompt: 'A car accelerates uniformly from rest to 20 m/s in 5 seconds. Calculate its acceleration.',
        options: ['4 m/s²', '2.5 m/s²', '100 m/s²', '5 m/s²'],
        correctIndex: 0,
        explanation: 'Using a = (v − u) / t = (20 − 0) / 5 = 4 m/s².',
      },
      {
        id: 'p2',
        prompt: 'What is the SI unit of electrical resistance?',
        options: ['Volt', 'Ampere', 'Ohm', 'Watt'],
        correctIndex: 2,
        explanation: 'Electrical resistance (R = V/I) is measured in Ohms (Ω).',
      },
      {
        id: 'p3',
        prompt: 'Calculate the current flowing through a 6 Ω resistor connected to a 12 V supply.',
        options: ['0.5 A', '2 A', '72 A', '18 A'],
        correctIndex: 1,
        explanation: 'By Ohm’s Law, I = V / R = 12 / 6 = 2 A.',
      },
      {
        id: 'p4',
        prompt: 'A wave has frequency 5 Hz and wavelength 4 m. What is its wave speed?',
        options: ['1.25 m/s', '9 m/s', '20 m/s', '0.8 m/s'],
        correctIndex: 2,
        explanation: 'Using v = fλ = 5 × 4 = 20 m/s.',
      },
      {
        id: 'p5',
        prompt: 'Calculate the kinetic energy of a 2 kg mass moving at 3 m/s.',
        options: ['6 J', '9 J', '18 J', '3 J'],
        correctIndex: 1,
        explanation: 'KE = ½mv² = ½ × 2 × 3² = 1 × 9 = 9 J.',
      },
    ],
  },
  {
    id: 'ecz-english-1121',
    subject: 'English',
    title: 'ECZ English Language — Structure & Rewrites',
    paperCode: '1121/2',
    level: 'Grades 10–12 · Forms 3–6 & GCE',
    durationMinutes: 12,
    questions: [
      {
        id: 'e1',
        prompt: 'Choose the best sentence that begins with "No sooner..." for: "He entered the room and the bell rang."',
        options: [
          'No sooner had he entered the room than the bell rang.',
          'No sooner he entered the room when the bell rang.',
          'No sooner did he entered the room than the bell rang.',
          'No sooner had he entered the room when the bell rang.',
        ],
        correctIndex: 0,
        explanation: '"No sooner" requires inverted auxiliary order ("had he entered") followed by "than".',
      },
      {
        id: 'e2',
        prompt: 'Identify the correct preposition: "The candidates were advised to abstain ____ copying."',
        options: ['with', 'for', 'from', 'against'],
        correctIndex: 2,
        explanation: 'The standard collocation is "abstain from".',
      },
      {
        id: 'e3',
        prompt: 'Rewrite correctly: "Although he worked hard, he failed the exam." (Begin with "Despite...")',
        options: [
          'Despite of working hard, he failed the exam.',
          'Despite working hard, he failed the exam.',
          'Despite he worked hard, he failed the exam.',
          'Despite of his hard work, he failed the exam.',
        ],
        correctIndex: 1,
        explanation: '"Despite" is never followed by "of"; use a gerund phrase or noun phrase directly after it.',
      },
      {
        id: 'e4',
        prompt: 'Which word is closest in meaning to "diligent"?',
        options: ['Careless', 'Hard-working', 'Silent', 'Impatient'],
        correctIndex: 1,
        explanation: 'Diligent means showing persistent, careful effort—hard-working.',
      },
      {
        id: 'e5',
        prompt: 'Choose the correct tag question: "She seldom misses tuition, ____?"',
        options: ['does she', "doesn't she", 'is she', "isn't she"],
        correctIndex: 0,
        explanation: '"Seldom" is negative in meaning, so it takes a positive tag question: "does she?".',
      },
    ],
  },
  {
    id: 'ecz-g9-prep',
    subject: 'Exam Prep',
    title: 'Form 1–2, Grade 9 & Grade 7 Foundation Quiz',
    paperCode: 'JSSCE / Form 1–2',
    level: 'Grades 7–10 · Forms 1–2',
    durationMinutes: 12,
    questions: [
      {
        id: 'g1',
        prompt: 'Express 0.35 as a fraction in its lowest terms.',
        options: ['7/20', '35/10', '3/5', '7/50'],
        correctIndex: 0,
        explanation: '0.35 = 35/100. Dividing numerator and denominator by 5 gives 7/20.',
      },
      {
        id: 'g2',
        prompt: 'Which organ pumps blood around the human body?',
        options: ['Lungs', 'Liver', 'Heart', 'Kidney'],
        correctIndex: 2,
        explanation: 'The heart is a muscular organ that circulates oxygenated and deoxygenated blood.',
      },
      {
        id: 'g3',
        prompt: 'Monze is located in which province of Zambia?',
        options: ['Central Province', 'Southern Province', 'Eastern Province', 'Copperbelt Province'],
        correctIndex: 1,
        explanation: 'Monze District lies in the Southern Province of Zambia.',
      },
      {
        id: 'g4',
        prompt: 'Find the perimeter of a rectangle with length 12 cm and width 7 cm.',
        options: ['19 cm', '38 cm', '84 cm', '24 cm'],
        correctIndex: 1,
        explanation: 'Perimeter = 2(l + w) = 2(12 + 7) = 2(19) = 38 cm.',
      },
      {
        id: 'g5',
        prompt: 'Simplify 4x + 3y − 2x + 5y.',
        options: ['2x + 8y', '6x + 8y', '2x − 2y', '6x − 2y'],
        correctIndex: 0,
        explanation: 'Collect like terms: (4x − 2x) + (3y + 5y) = 2x + 8y.',
      },
    ],
  },
];
