export type BackgroundArchetype =
  | 'code'
  | 'processor'
  | 'neural'
  | 'grid-wave'
  | 'orbital'
  | 'market'
  | 'helix'
  | 'arena'
  | 'spectrum'
  | 'chronicle'
  | 'fluid'
  | 'radar'
  | 'blueprint'
  | 'prism'
  | 'lattice'
  | 'editorial';

export interface BackgroundPalette {
  bgCenter: string;
  bgMid: string;
  bgEdge: string;
  accent: string;
  secondary: string;
  particle: string;
}

export interface BackgroundPreset {
  id: string;
  label: string;
  hudLabel: string;
  category: string;
  archetype: BackgroundArchetype;
  variant: 0 | 1 | 2 | 3;
  colors: BackgroundPalette;
  keywords: readonly string[];
}

type RawEntry = readonly [
  id: string,
  label: string,
  hudLabel: string,
  archetype: BackgroundArchetype,
  variant: 0 | 1 | 2 | 3,
  bgCenter: string,
  bgMid: string,
  bgEdge: string,
  accent: string,
  secondary: string,
  particle: string,
  keywords: readonly string[],
];

function defineCategory(category: string, items: readonly RawEntry[]): BackgroundPreset[] {
  return items.map(
    ([
      id,
      label,
      hudLabel,
      archetype,
      variant,
      bgCenter,
      bgMid,
      bgEdge,
      accent,
      secondary,
      particle,
      keywords,
    ]) => ({
      id,
      label,
      hudLabel,
      category,
      archetype,
      variant,
      colors: { bgCenter, bgMid, bgEdge, accent, secondary, particle },
      keywords,
    }),
  );
}

// 15 Domains × 12 Themes = 180 Personalized Procedural Backgrounds
const CATALOG_LIST = [
  ...defineCategory('Software, Code & Cybersecurity', [
    ['code', 'Source Code IDE', 'SOFTWARE & SOURCE CODE', 'code', 0, '#0a2540', '#07111e', '#03070e', '#38bdf8', '#c084fc', '#60a5fa', ['code', 'software', 'programming', 'typescript', 'javascript', 'python', 'rust', 'developer', 'compiler', 'ide']],
    ['terminal-bash', 'Linux Shell Terminal', 'CLI SHELL RUNTIME', 'code', 1, '#062b1f', '#04140f', '#020806', '#34d399', '#22d3ee', '#4ade80', ['linux', 'terminal', 'bash', 'cli', 'shell', 'command line', 'devops', 'ubuntu', 'script']],
    ['cybersecurity', 'Cyber Firewall Shield', 'CYBER DEFENSE GRID', 'radar', 2, '#2a0d1c', '#130710', '#060308', '#fb7185', '#38bdf8', '#fda4af', ['cybersecurity', 'hack', 'hacker', 'breach', 'malware', 'phishing', 'firewall', 'zero day', 'security']],
    ['blockchain-nodes', 'Blockchain Ledger', 'DISTRIBUTED LEDGER', 'lattice', 1, '#10243e', '#081222', '#030710', '#38bdf8', '#fbbf24', '#7dd3fc', ['blockchain', 'web3', 'ethereum', 'smart contract', 'defi', 'ledger', 'nft', 'decentralized']],
    ['cloud-mesh', 'Cloud Cluster Mesh', 'CLOUD INFRASTRUCTURE', 'lattice', 0, '#0f2744', '#081529', '#030812', '#60a5fa', '#2dd4bf', '#93c5fd', ['cloud', 'aws', 'kubernetes', 'docker', 'microservice', 'datacenter', 'serverless', 'hosting']],
    ['api-gateway', 'API Packet Router', 'API DATA STREAMS', 'grid-wave', 1, '#0d293e', '#071625', '#030911', '#22d3ee', '#a78bfa', '#67e8f9', ['api', 'rest', 'graphql', 'webhook', 'endpoint', 'json', 'protocol', 'backend']],
    ['database-shards', 'Database Storage Shards', 'SHARDED STORAGE', 'blueprint', 2, '#13263d', '#091422', '#040810', '#38bdf8', '#10b981', '#93c5fd', ['database', 'sql', 'postgres', 'redis', 'mongodb', 'query', 'index', 'storage']],
    ['git-branches', 'Git Commit Graph', 'VERSION TOPOLOGY', 'neural', 2, '#1f163c', '#0e0b20', '#05040d', '#f472b6', '#38bdf8', '#c4b5fd', ['git', 'github', 'commit', 'branch', 'open source', 'pull request', 'repository']],
    ['vr-wireframe', '3D Wireframe Viewport', '3D MESH ENGINE', 'prism', 1, '#1d1442', '#0c0a24', '#04040e', '#a78bfa', '#22d3ee', '#c4b5fd', ['vr', 'ar', '3d', 'blender', 'unreal engine', 'unity', 'metaverse', 'ray tracing', 'shader']],
    ['game-physics', 'Game Physics Vectors', 'PHYSICS COLLISION', 'arena', 2, '#28173c', '#120a21', '#06030c', '#c084fc', '#fbbf24', '#e9d5ff', ['game dev', 'physics engine', 'hitbox', 'fps', 'frame rate', 'procedural generation']],
    ['encryption-vault', 'RSA Cipher Vault', 'CRYPTOGRAPHIC RINGS', 'chronicle', 2, '#0b2936', '#05141c', '#02080d', '#2dd4bf', '#38bdf8', '#5eead4', ['encryption', 'cipher', 'password', 'rsa', 'aes', 'privacy', 'vpn', 'cryptography']],
    ['bug-debugger', 'Stack Trace Inspector', 'RUNTIME DIAGNOSTICS', 'code', 2, '#2d1420', '#150910', '#070306', '#fb7185', '#fbbf24', '#fda4af', ['bug', 'debug', 'crash', 'outage', 'stack trace', 'patch', 'hotfix', 'error']],
  ]),

  ...defineCategory('Hardware, Silicon & Robotics', [
    ['processor', 'Silicon Processor Die', 'SILICON PROCESSOR DIE', 'processor', 0, '#0a2540', '#07111e', '#03070e', '#38bdf8', '#fbbf24', '#60a5fa', ['processor', 'cpu', 'silicon', 'chip', 'wafer', 'semiconductor', 'transistor', 'tsmc', 'intel', 'amd', 'apple m']],
    ['gpu-clusters', 'GPU Tensor Core Array', 'TENSOR CORE MATRIX', 'processor', 1, '#082d26', '#041614', '#020908', '#34d399', '#38bdf8', '#6ee7b7', ['gpu', 'nvidia', 'cuda', 'tensor', 'vram', 'rtx', 'compute cluster', 'supercomputer']],
    ['robotics-arm', 'Robotics Kinematics', 'SERVO KINEMATICS', 'blueprint', 0, '#2a1f14', '#140e09', '#070503', '#f59e0b', '#38bdf8', '#fcd34d', ['robot', 'robotics', 'humanoid', 'boston dynamics', 'servo', 'actuator', 'mechatronics']],
    ['drone-telemetry', 'Drone Flight HUD', 'UAV FLIGHT TELEMETRY', 'radar', 1, '#0a2838', '#05151f', '#02080d', '#22d3ee', '#f59e0b', '#67e8f9', ['drone', 'quadcopter', 'uav', 'fpv', 'aerial', 'flight controller']],
    ['lidar-scan', 'LiDAR Point-Cloud Scan', 'LIDAR POINT CLOUD', 'lattice', 2, '#082b34', '#04141a', '#02070b', '#2dd4bf', '#60a5fa', '#5eead4', ['lidar', 'point cloud', '3d scan', 'laser scan', 'mapping', 'depth sensor']],
    ['pcb-motherboard', 'PCB Copper Traces', 'COPPER PCB ROUTING', 'processor', 2, '#0c2d1d', '#06170f', '#020906', '#4ade80', '#f59e0b', '#86efac', ['pcb', 'motherboard', 'circuit board', 'solder', 'microcontroller', 'arduino', 'raspberry pi']],
    ['battery-cells', 'Solid-State Battery Cells', 'ENERGY CELL ARCHITECTURE', 'processor', 3, '#0b2d36', '#05161c', '#02090c', '#38bdf8', '#4ade80', '#7dd3fc', ['battery', 'solid state', 'lithium', 'ev', 'tesla', 'charging', 'cathode', 'anode', 'kwh']],
    ['electric-motor', 'Electromagnetic Stator', 'STATOR FLUX RINGS', 'orbital', 2, '#142645', '#0a1326', '#040710', '#60a5fa', '#fbbf24', '#93c5fd', ['electric motor', 'stator', 'rotor', 'torque', 'drivetrain', 'induction', 'magnet']],
    ['quantum-fridge', 'Quantum Cryostat', 'DILUTION CRYOSTAT', 'orbital', 3, '#291e0e', '#140f08', '#060503', '#fbbf24', '#38bdf8', '#fde68a', ['quantum computer', 'qubit', 'cryostat', 'superconducting', 'quantum supremacy', 'ibm quantum']],
    ['server-rack', 'Fiber Optic Server Blades', 'FIBER BACKBONE', 'code', 3, '#0e1f3d', '#060f20', '#02060e', '#38bdf8', '#22d3ee', '#60a5fa', ['server', 'rack', 'fiber optic', 'data center', 'bandwidth', 'ethernet']],
    ['laser-photonics', 'Optical Photonics Waveguide', 'PHOTONIC WAVEGUIDE', 'prism', 0, '#1f123d', '#0e081f', '#04030c', '#f472b6', '#38bdf8', '#f9a8d4', ['photonic', 'laser', 'optical', 'wavelength', 'fiber laser', 'optics']],
    ['sensor-radar', 'Doppler Array Sweep', 'DOPPLER PHASE ARRAY', 'radar', 0, '#0a2b2c', '#051517', '#02080a', '#34d399', '#22d3ee', '#6ee7b7', ['radar', 'doppler', 'antenna', '5g', '6g', 'rf', 'spectrum', 'wireless']],
  ]),

  ...defineCategory('AI & Cognitive Systems', [
    ['neural', 'Deep Neural Network', 'NEURAL ARCHITECTURE', 'neural', 0, '#221445', '#0c0d22', '#04060d', '#38bdf8', '#a78bfa', '#c4b5fd', ['neural', 'deep learning', 'machine learning', 'artificial intelligence', 'ai', 'backpropagation']],
    ['llm-tokens', 'LLM Attention Matrix', 'TRANSFORMER ATTENTION', 'lattice', 3, '#1b1642', '#0d0b24', '#04040f', '#a78bfa', '#34d399', '#ddd6fe', ['llm', 'chatgpt', 'gemini', 'claude', 'openai', 'token', 'transformer', 'prompt', 'gpt']],
    ['computer-vision', 'Computer Vision Scanner', 'OBJECT RECOGNITION', 'arena', 3, '#0b283b', '#05131f', '#02070d', '#38bdf8', '#4ade80', '#7dd3fc', ['computer vision', 'yolo', 'facial recognition', 'tracking', 'camera ai', 'segmentation']],
    ['voice-waveform', 'Acoustic Speech Spectrum', 'NEURAL VOICE WAVEFORM', 'spectrum', 1, '#1e1640', '#0e0b22', '#05040e', '#38bdf8', '#f472b6', '#93c5fd', ['tts', 'voice ai', 'speech', 'audio cloning', 'whisper', 'acoustic', 'microphone']],
    ['autonomous-car', 'Autonomous Lane Vector', 'AUTOPILOT PATHING', 'grid-wave', 2, '#0a253a', '#051220', '#02070d', '#22d3ee', '#34d399', '#67e8f9', ['self driving', 'autonomous', 'waymo', 'fsd', 'autopilot', 'robotaxi']],
    ['agent-swarm', 'Multi-Agent Swarm', 'AGENTIC SWARM WEB', 'neural', 1, '#162642', '#0a1224', '#04060f', '#60a5fa', '#fbbf24', '#93c5fd', ['ai agent', 'swarm', 'automation', 'workflow', 'autonomous agent', 'multi-agent']],
    ['brain-synapse', 'Cortical Synapse Firing', 'SYNAPTIC PLASTICITY', 'neural', 3, '#2d1338', '#15081d', '#06030a', '#f472b6', '#a78bfa', '#f9a8d4', ['synapse', 'neuroscience', 'brain', 'neuron', 'cortex', 'bci', 'neuralink']],
    ['memory-graph', 'Knowledge Graph Web', 'SEMANTIC GRAPH', 'lattice', 0, '#102938', '#07141f', '#02080d', '#2dd4bf', '#60a5fa', '#5eead4', ['knowledge graph', 'rag', 'embeddings', 'vector database', 'semantic search']],
    ['generative-diffusion', 'Latent Diffusion Field', 'LATENT DENOISING', 'fluid', 2, '#2b1440', '#140921', '#06030d', '#e879f9', '#38bdf8', '#f0abfc', ['diffusion', 'image generation', 'midjourney', 'sora', 'video ai', 'generative']],
    ['alignment-prism', 'AI Safety Prism Shield', 'ALIGNMENT GUARDRAILS', 'prism', 2, '#102740', '#071423', '#03080e', '#38bdf8', '#34d399', '#93c5fd', ['ai safety', 'alignment', 'agi', 'ethics', 'hallucination', 'guardrail']],
    ['chess-engine', 'Alpha-Beta Search Tree', 'GAME TREE SEARCH', 'blueprint', 3, '#211c33', '#100e1c', '#05050a', '#fbbf24', '#60a5fa', '#fde68a', ['chess', 'alphazero', 'stockfish', 'minimax', 'strategy', 'grandmaster', 'game theory']],
    ['tech', 'Systems Telemetry', 'SYSTEMS TELEMETRY', 'grid-wave', 0, '#0a2540', '#07111e', '#03070e', '#60a5fa', '#38bdf8', '#93c5fd', ['tech', 'telemetry', 'digital', 'network', 'systems', 'monitoring']],
  ]),

  ...defineCategory('Space, Astrophysics & Aviation', [
    ['space', 'Deep Space Nebula', 'DEEP SPACE & ORBIT', 'orbital', 0, '#18143a', '#0b0e1e', '#04060d', '#a78bfa', '#60a5fa', '#e2e8f0', ['space', 'planet', 'orbit', 'galaxy', 'nebula', 'nasa', 'cosmos', 'universe']],
    ['black-hole', 'Black Hole Event Horizon', 'GRAVITATIONAL LENSING', 'orbital', 1, '#2a120a', '#130806', '#040203', '#fb923c', '#facc15', '#fed7aa', ['black hole', 'event horizon', 'singularity', 'hawking', 'gravity', 'relativity', 'spacetime']],
    ['mars-colony', 'Mars Habitat Dome', 'MARS COLONY TELEMETRY', 'blueprint', 1, '#3b170e', '#1c0b07', '#090403', '#f97316', '#fbbf24', '#fdba74', ['mars', 'red planet', 'colony', 'terraform', 'rover', 'perseverance']],
    ['rocket-launch', 'Orbital Ascent Arc', 'TRAJECTORY TELEMETRY', 'arena', 1, '#122242', '#081024', '#03060f', '#38bdf8', '#fb923c', '#93c5fd', ['rocket', 'spacex', 'starship', 'falcon', 'launch', 'booster', 'propulsion', 'orbit']],
    ['satellite-orbit', 'LEO Satellite Grid', 'CONSTELLATION LINK', 'orbital', 2, '#0c233d', '#061121', '#02060e', '#38bdf8', '#2dd4bf', '#7dd3fc', ['satellite', 'starlink', 'gps', 'iss', 'space station', 'telemetry link']],
    ['james-webb', 'JWST Gold Hex Mirrors', 'INFRARED MIRROR ARRAY', 'lattice', 1, '#2e220a', '#171106', '#070502', '#fbbf24', '#f59e0b', '#fde68a', ['james webb', 'jwst', 'telescope', 'hubble', 'infrared', 'deep field']],
    ['solar-flare', 'Solar Corona Plasma', 'CORONAL MASS EJECTION', 'fluid', 3, '#3d1908', '#1e0b04', '#0a0302', '#fb923c', '#facc15', '#fef08a', ['sun', 'solar flare', 'cme', 'geomagnetic storm', 'corona', 'sunspot']],
    ['exoplanet-transit', 'Exoplanet Light Curve', 'TRANSIT PHOTOMETRY', 'market', 2, '#131b42', '#090d22', '#03050f', '#818cf8', '#38bdf8', '#c7d2fe', ['exoplanet', 'habitable', 'kepler', 'light year', 'alien world', 'goldilocks']],
    ['pulsar-beacon', 'Neutron Pulsar Beams', 'NEUTRON SPIN BEACON', 'radar', 3, '#171547', '#0b0a26', '#040410', '#38bdf8', '#e879f9', '#bae6fd', ['pulsar', 'neutron star', 'supernova', 'magnetar', 'gamma ray']],
    ['supersonic-jet', 'Mach Shockwave Cone', 'AERODYNAMIC MACH', 'arena', 0, '#102642', '#071324', '#03070f', '#60a5fa', '#e2e8f0', '#bfdbfe', ['fighter jet', 'supersonic', 'mach', 'aviation', 'aircraft', 'stealth', 'concorde', 'boeing', 'airbus']],
    ['lunar-base', 'Lunar South Pole', 'ARTEMIS LUNAR BASIN', 'chronicle', 1, '#1d2432', '#0f131c', '#05070c', '#cbd5e1', '#38bdf8', '#e2e8f0', ['moon', 'lunar', 'artemis', 'apollo', 'crater', 'eclipse']],
    ['constellation-map', 'Astrometric Star Map', 'CELESTIAL ASTROMETRY', 'lattice', 2, '#121938', '#080c1e', '#03040c', '#93c5fd', '#fbbf24', '#e0f2fe', ['star', 'constellation', 'milky way', 'andromeda', 'astronomy', 'asteroid', 'comet']],
  ]),

  ...defineCategory('Finance, Economics & Business', [
    ['finance', 'Market Candlesticks', 'MARKET ANALYTICS', 'market', 0, '#072b24', '#051415', '#020709', '#10b981', '#38bdf8', '#5eead4', ['stock', 'market', 'finance', 'trading', 'wall street', 'sp500', 'nasdaq', 'investing']],
    ['crypto-orderbook', 'Crypto Depth Heatmap', 'ORDERBOOK LIQUIDITY', 'market', 1, '#261a08', '#140d05', '#070502', '#f59e0b', '#10b981', '#fcd34d', ['crypto', 'bitcoin', 'btc', 'sol', 'altcoin', 'halving', 'wallet', 'exchange']],
    ['macro-inflation', 'Yield Curve & Inflation', 'MACRO YIELD CURVE', 'grid-wave', 3, '#26141a', '#130a0d', '#060305', '#fb7185', '#fbbf24', '#fecdd3', ['inflation', 'recession', 'cpi', 'gdp', 'interest rate', 'treasury', 'debt']],
    ['real-estate-grid', 'Real Estate Valuation', 'URBAN LAND PARCELS', 'blueprint', 2, '#102829', '#071416', '#020809', '#2dd4bf', '#fbbf24', '#99f6e4', ['real estate', 'housing', 'mortgage', 'rent', 'property', 'landlord', 'commercial']],
    ['supply-chain', 'Global Trade Freight Arcs', 'LOGISTICS CORRIDORS', 'orbital', 2, '#0c263b', '#061321', '#02070e', '#38bdf8', '#f59e0b', '#7dd3fc', ['supply chain', 'shipping', 'cargo', 'tariff', 'import', 'export', 'port', 'logistics']],
    ['venture-capital', 'Growth S-Curve Scale', 'VENTURE GROWTH CURVE', 'market', 3, '#171b40', '#0b0e24', '#040510', '#818cf8', '#34d399', '#a5b4fc', ['startup', 'venture capital', 'unicorn', 'ipo', 'valuation', 'founder', 'pitch']],
    ['central-bank', 'Reserve Gold Vault', 'MONETARY RESERVES', 'chronicle', 0, '#2e230d', '#171107', '#070502', '#fbbf24', '#cbd5e1', '#fde68a', ['fed', 'federal reserve', 'gold', 'bullion', 'central bank', 'dollar', 'currency']],
    ['saas-metrics', 'SaaS Revenue Cohorts', 'MRR COHORT METRICS', 'market', 2, '#0b253d', '#051221', '#02070e', '#38bdf8', '#a78bfa', '#7dd3fc', ['saas', 'b2b', 'subscription', 'churn', 'arr', 'mrr', 'software business']],
    ['ecommerce-funnel', 'Conversion Funnel Flow', 'FUNNEL CONVERSION', 'prism', 3, '#19263e', '#0c1423', '#04070e', '#34d399', '#60a5fa', '#6ee7b7', ['ecommerce', 'shopify', 'amazon', 'dropshipping', 'sales', 'marketing', 'brand']],
    ['forex-pulse', 'FX Pair Crosshairs', 'FOREX LIQUIDITY', 'market', 0, '#0a2933', '#05141b', '#02070b', '#22d3ee', '#34d399', '#67e8f9', ['forex', 'eur', 'yen', 'pound', 'exchange rate', 'remittance']],
    ['tax-audit', 'Ledger Balance Sheet', 'FISCAL AUDIT LEDGER', 'editorial', 1, '#182433', '#0c131d', '#04070b', '#94a3b8', '#38bdf8', '#cbd5e1', ['tax', 'irs', 'accounting', 'audit', 'credit score', 'budget', 'retirement', '401k']],
    ['startup-roadmap', 'Scaling Milestone Arc', 'EXECUTION ROADMAP', 'blueprint', 0, '#0e2440', '#061224', '#020710', '#60a5fa', '#fbbf24', '#93c5fd', ['side hustle', 'passive income', 'freelance', 'millionaire', 'wealth', 'career']],
  ]),

  ...defineCategory('Science, Biotech & Medicine', [
    ['science', 'DNA Double Helix', 'MOLECULAR SCIENCE', 'helix', 0, '#092c3e', '#061523', '#02080f', '#34d399', '#38bdf8', '#a7f3d0', ['dna', 'gene', 'genetics', 'molecule', 'biology', 'biotech', 'science']],
    ['crispr-gene', 'CRISPR Base Editor', 'CRISPR GENE EDITING', 'helix', 1, '#092e2b', '#041717', '#020909', '#2dd4bf', '#a78bfa', '#5eead4', ['crispr', 'cas9', 'gene editing', 'mutation', 'genome', 'rna', 'mrna']],
    ['protein-folding', 'Protein Ribbon Fold', 'PROTEIN FOLDING', 'fluid', 1, '#1d1645', '#0e0b24', '#04040e', '#a78bfa', '#34d399', '#c4b5fd', ['protein', 'enzyme', 'alphafold', 'amino acid', 'peptide', 'collagen']],
    ['cell-mitosis', 'Cellular Microscope', 'CELLULAR MITOSIS', 'orbital', 3, '#0a2e22', '#041712', '#020907', '#4ade80', '#22d3ee', '#86efac', ['cell', 'mitochondria', 'bacteria', 'virus', 'stem cell', 'microscope', 'microbe']],
    ['mri-neuro', 'Brain Axial Scan', 'CORTICAL MRI SCAN', 'radar', 2, '#0a233d', '#051221', '#02070e', '#38bdf8', '#f472b6', '#7dd3fc', ['mri', 'ct scan', 'radiology', 'neurology', 'alzheimer', 'dementia', 'concussion']],
    ['chemistry-bonds', 'Molecular Benzene Rings', 'CHEMICAL LATTICE', 'lattice', 1, '#0b2c38', '#05161e', '#02080d', '#22d3ee', '#fbbf24', '#67e8f9', ['chemistry', 'chemical', 'acid', 'polymer', 'catalyst', 'reaction', 'periodic table']],
    ['quantum-orbitals', 'Atomic Electron Shells', 'QUANTUM WAVEFUNCTION', 'orbital', 1, '#1c1545', '#0d0a24', '#04030e', '#818cf8', '#38bdf8', '#c7d2fe', ['atom', 'electron', 'proton', 'photon', 'quantum physics', 'entanglement', 'boson']],
    ['particle-collider', 'CERN Track Detector', 'PARTICLE COLLIDER', 'orbital', 0, '#2a133b', '#14091f', '#05030b', '#f472b6', '#38bdf8', '#fbcfe8', ['cern', 'lhc', 'particle', 'accelerator', 'antimatter', 'dark matter', 'fusion']],
    ['vaccine-antibody', 'Immune Antibody Bind', 'IMMUNE RESPONSE', 'helix', 2, '#102c3d', '#071622', '#02080e', '#38bdf8', '#fb7185', '#bae6fd', ['vaccine', 'immune', 'antibody', 'clinical trial', 'fda', 'medicine', 'health']],
    ['pharma-lab', 'Microfluidic Lab Assay', 'MICROFLUIDIC ASSAY', 'code', 1, '#0b2d30', '#05161a', '#02090b', '#2dd4bf', '#60a5fa', '#99f6e4', ['pharma', 'drug', 'ozempic', 'insulin', 'glp1', 'supplement', 'vitamin']],
    ['cardiac-ecg', 'Cardiac ECG Rhythm', 'CARDIAC TELEMETRY', 'spectrum', 2, '#33111c', '#18080f', '#080306', '#fb7185', '#34d399', '#fda4af', ['heart', 'ecg', 'blood pressure', 'cardio', 'cholesterol', 'medical', 'surgery']],
    ['longevity-telomere', 'Longevity Biomarkers', 'CELLULAR LONGEVITY', 'helix', 3, '#112a3d', '#071522', '#02080e', '#fbbf24', '#2dd4bf', '#fde68a', ['longevity', 'aging', 'lifespan', 'biohacking', 'telomere', 'nad']],
  ]),

  ...defineCategory('Earth, Climate & Energy', [
    ['ocean', 'Oceanic Abyss Waves', 'OCEANIC DEPTHS', 'fluid', 0, '#072e3a', '#051520', '#02080d', '#2dd4bf', '#38bdf8', '#5eead4', ['ocean', 'sea', 'pacific', 'atlantic', 'underwater', 'brine', 'marine', 'wave']],
    ['coral-reef', 'Bioluminescent Reef', 'MARINE ECOSYSTEM', 'fluid', 1, '#083033', '#04181d', '#020a0d', '#22d3ee', '#f472b6', '#67e8f9', ['coral', 'reef', 'whale', 'shark', 'dolphin', 'octopus', 'fish', 'jellyfish']],
    ['deep-trench', 'Sonar Bathymetry', 'TRENCH BATHYMETRY', 'grid-wave', 2, '#062133', '#03101c', '#01060b', '#38bdf8', '#2dd4bf', '#7dd3fc', ['mariana trench', 'submarine', 'shipwreck', 'deep sea', 'titan', 'hydrothermal']],
    ['hurricane-vortex', 'Cyclone Isobar Vortex', 'ATMOSPHERIC CYCLONE', 'radar', 1, '#12293d', '#081421', '#03080e', '#60a5fa', '#cbd5e1', '#bae6fd', ['hurricane', 'tornado', 'storm', 'typhoon', 'cyclone', 'weather', 'flood']],
    ['aurora-borealis', 'Aurora Solar Curtains', 'AURORA MAGNETOSPHERE', 'fluid', 2, '#092b2c', '#061521', '#02070e', '#34d399', '#a78bfa', '#6ee7b7', ['aurora', 'northern lights', 'arctic', 'antarctica', 'magnetic pole']],
    ['volcano-magma', 'Tectonic Magma Seismograph', 'SEISMIC TECTONICS', 'spectrum', 3, '#3b150c', '#1c0906', '#080302', '#f97316', '#ef4444', '#fdba74', ['volcano', 'earthquake', 'magma', 'lava', 'tectonic', 'eruption', 'ring of fire']],
    ['glacier-core', 'Ice Core Stratigraphy', 'GLACIAL STRATA', 'editorial', 2, '#102c3d', '#081622', '#03090f', '#7dd3fc', '#e0f2fe', '#bae6fd', ['glacier', 'ice age', 'permafrost', 'climate', 'melting', 'snow', 'avalanche']],
    ['fusion-tokamak', 'Tokamak Fusion Torus', 'PLASMA TOKAMAK', 'orbital', 0, '#2c133b', '#160922', '#06030d', '#f472b6', '#fbbf24', '#f9a8d4', ['nuclear', 'fusion', 'tokamak', 'reactor', 'uranium', 'iter', 'plasma']],
    ['wind-turbines', 'Aerodynamic Wind Wake', 'TURBINE AERODYNAMICS', 'grid-wave', 1, '#09292e', '#041418', '#02080b', '#34d399', '#7dd3fc', '#a7f3d0', ['wind energy', 'turbine', 'renewable', 'grid', 'clean energy']],
    ['solar-array', 'Heliostat Mirror Array', 'SOLAR CONCENTRATOR', 'prism', 1, '#2d210b', '#171106', '#070502', '#facc15', '#38bdf8', '#fef08a', ['solar', 'photovoltaic', 'panel', 'desert power', 'geothermal']],
    ['forest-canopy', 'Forest Carbon Flux', 'BIOSPHERE CANOPY', 'lattice', 3, '#0a2b1a', '#05160e', '#020905', '#4ade80', '#2dd4bf', '#86efac', ['forest', 'amazon', 'tree', 'wildlife', 'nature', 'ecosystem', 'wildfire', 'animal']],
    ['lightning-storm', 'Atmospheric Lightning Arc', 'HIGH-VOLTAGE ARC', 'neural', 2, '#1c1840', '#0d0c24', '#04040e', '#93c5fd', '#e879f9', '#e0f2fe', ['lightning', 'thunder', 'electricity', 'voltage', 'tesla coil', 'emp']],
  ]),

  ...defineCategory('History, Civilization & Law', [
    ['history', 'Bronze Astrolabe Clock', 'HISTORICAL CHRONICLE', 'chronicle', 0, '#362514', '#19120b', '#0a0704', '#f59e0b', '#fbbf24', '#fcd34d', ['history', 'ancient', 'bronze', 'astrolabe', 'museum', 'century', 'artifact']],
    ['roman-arch', 'Imperial Marble Columns', 'CLASSICAL ANTIQUITY', 'chronicle', 1, '#332418', '#1a120c', '#090604', '#eab308', '#e2e8f0', '#fde68a', ['rome', 'roman', 'greece', 'greek', 'sparta', 'empire', 'julius caesar', 'colosseum']],
    ['egypt-hieroglyph', 'Sandstone Pyramid Geometry', 'ANCIENT MONUMENT', 'prism', 2, '#3b2810', '#1d1408', '#0a0703', '#fbbf24', '#f97316', '#fde047', ['egypt', 'pyramid', 'pharaoh', 'sphinx', 'nile', 'tutankhamun', 'mesopotamia']],
    ['medieval-map', 'Nautical Compass Rose', 'AGE OF DISCOVERY', 'chronicle', 2, '#2d2214', '#16110a', '#080604', '#d97706', '#38bdf8', '#fcd34d', ['medieval', 'knight', 'viking', 'pirate', 'ship', 'explorer', 'columbus', 'castle']],
    ['industrial-gears', 'Steam Era Clockwork', 'INDUSTRIAL MECHANICS', 'chronicle', 3, '#2b2016', '#15100b', '#070504', '#f59e0b', '#94a3b8', '#fed7aa', ['industrial revolution', 'steam engine', 'locomotive', 'factory', 'edison', 'wright brothers']],
    ['world-war-radar', 'Tactical Command Grid', 'HISTORICAL STRATEGY', 'radar', 0, '#1e281d', '#0f140f', '#050705', '#84cc16', '#fbbf24', '#bef264', ['world war', 'ww2', 'ww1', 'battle', 'military', 'army', 'navy', 'tank', 'normandy']],
    ['space-race', 'Apollo 11 Telemetry', 'APOLLO TELEMETRY', 'blueprint', 3, '#172336', '#0b111c', '#04060c', '#38bdf8', '#f59e0b', '#e2e8f0', ['space race', 'moon landing', 'apollo 11', 'sputnik', 'nasa history']],
    ['constitutional-law', 'Scales of Justice', 'LAW & CONSTITUTION', 'editorial', 3, '#261f18', '#14100d', '#070504', '#fbbf24', '#cbd5e1', '#fde68a', ['law', 'court', 'supreme court', 'judge', 'trial', 'verdict', 'constitution', 'crime', 'legal']],
    ['archaeology-strata', 'Excavation Strata Layers', 'STRATIGRAPHY ARCHIVE', 'editorial', 2, '#302318', '#18110c', '#080604', '#d97706', '#2dd4bf', '#fcd34d', ['archaeology', 'fossil', 'dinosaur', 't-rex', 'pompeii', 'excavation', 'ruins']],
    ['printing-press', 'Editorial Broadsheet Type', 'HISTORICAL ARCHIVE', 'editorial', 0, '#29221a', '#15110d', '#070604', '#e2e8f0', '#f59e0b', '#f1f5f9', ['printing press', 'gutenberg', 'library', 'manuscript', 'book', 'renaissance', 'bible']],
    ['silk-road', 'Silk Road Trade Map', 'TRANSCONTINENTAL ROUTE', 'lattice', 2, '#362112', '#1a1009', '#090503', '#f59e0b', '#fb7185', '#fde68a', ['silk road', 'dynasty', 'samurai', 'shogun', 'ottoman', 'persian', 'aztec', 'maya']],
    ['cold-war-sonar', 'Submarine Sonar Sweep', 'SONAR INTERCEPT', 'radar', 2, '#0a2626', '#041313', '#020707', '#2dd4bf', '#4ade80', '#5eead4', ['cold war', 'espionage', 'cia', 'kgb', 'bunker', 'classified', 'spy', 'nuclear submarine']],
  ]),

  ...defineCategory('Psychology, Philosophy & Productivity', [
    ['psychology-mind', 'Cognitive Bias Labyrinth', 'COGNITIVE ARCHITECTURE', 'blueprint', 1, '#261842', '#120c22', '#05040d', '#a78bfa', '#38bdf8', '#ddd6fe', ['psychology', 'bias', 'manipulation', 'body language', 'charisma', 'mindset']],
    ['dopamine-loop', 'Dopamine Spike Curve', 'NEURAL REWARD LOOP', 'market', 2, '#361438', '#190a1c', '#070309', '#f472b6', '#fbbf24', '#f9a8d4', ['dopamine', 'addiction', 'scrolling', 'tiktok brain', 'reward', 'motivation']],
    ['sleep-cycles', 'REM Sleep Stage Waves', 'CIRCADIAN REM CYCLES', 'fluid', 3, '#141a3d', '#0a0d21', '#03040d', '#818cf8', '#38bdf8', '#c7d2fe', ['sleep', 'rem', 'dream', 'lucid dream', 'insomnia', 'melatonin', 'circadian']],
    ['focus-flow', 'Deep Focus Tunnel', 'FLOW STATE VECTOR', 'prism', 0, '#0e2440', '#061224', '#02060e', '#38bdf8', '#60a5fa', '#bae6fd', ['focus', 'deep work', 'adhd', 'concentration', 'attention span', 'flow state']],
    ['memory-palace', 'Spatial Memory Rooms', 'MEMORY PALACE', 'lattice', 0, '#1e2042', '#0e1024', '#04050f', '#60a5fa', '#c084fc', '#bfdbfe', ['memory', 'study', 'learn faster', 'iq', 'intelligence', 'genius', 'recall']],
    ['stoic-compass', 'Stoic Balance Pendulum', 'PHILOSOPHICAL BALANCE', 'chronicle', 1, '#24221e', '#12110f', '#060605', '#e2e8f0', '#fbbf24', '#cbd5e1', ['stoicism', 'marcus aurelius', 'philosophy', 'nietzsche', 'plato', 'aristotle', 'meaning']],
    ['decision-tree', 'Probability Decision Fork', 'DECISION TOPOLOGY', 'neural', 1, '#10273d', '#071320', '#02070d', '#34d399', '#38bdf8', '#6ee7b7', ['decision', 'overthinking', 'rationality', 'logic', 'paradox', 'chess']],
    ['habit-streaks', 'Atomic Habit Matrix', 'COMPOUND MOMENTUM', 'processor', 2, '#0a2b25', '#051513', '#020807', '#34d399', '#fbbf24', '#6ee7b7', ['habit', 'discipline', 'consistency', 'morning routine', 'productivity', 'self improvement']],
    ['mirror-perception', 'Optical Illusion Lattice', 'PERCEPTION SHIFT', 'prism', 2, '#241740', '#110b21', '#05030b', '#c084fc', '#22d3ee', '#e9d5ff', ['illusion', 'perception', 'consciousness', 'simulation', 'reality', 'deja vu']],
    ['social-network', 'Social Influence Graph', 'SOCIAL GRAPH', 'lattice', 3, '#172345', '#0b1224', '#04060f', '#60a5fa', '#f472b6', '#93c5fd', ['social media', 'loneliness', 'friendship', 'communication', 'persuasion', 'confidence']],
    ['meditation-breath', 'Coherent Breath Rings', 'MINDFULNESS COHERENCE', 'orbital', 3, '#0b2b30', '#051619', '#02080a', '#5eead4', '#93c5fd', '#99f6e4', ['meditation', 'anxiety', 'stress', 'cortisol', 'breathing', 'calm', 'mental health']],
    ['time-management', 'Pomodoro Chronometer', 'TIME BLOCK ENGINE', 'chronicle', 0, '#2b1e16', '#150f0b', '#070504', '#fb923c', '#38bdf8', '#fed7aa', ['time management', 'procrastination', 'deadline', 'routine', 'schedule']],
  ]),

  ...defineCategory('Cinema, Music, Art & Gaming', [
    ['cinema', 'Stage & Lens Equalizer', 'STAGE & AUDIO', 'spectrum', 0, '#36132f', '#150918', '#060309', '#f472b6', '#fbbf24', '#f9a8d4', ['cinema', 'movie', 'film', 'hollywood', 'director', 'oscar', 'trailer', 'actor']],
    ['film-reel', '35mm Celluloid Frames', 'CELLULOID REEL', 'chronicle', 3, '#2e1b18', '#170d0c', '#070404', '#fbbf24', '#f472b6', '#fde68a', ['35mm', 'imax', 'cinematography', 'pixar', 'animation', 'anime', 'studio ghibli']],
    ['synthwave-grid', 'Synthwave Horizon Sun', 'RETROWAVE HORIZON', 'grid-wave', 0, '#36103b', '#170821', '#06020d', '#f472b6', '#22d3ee', '#f0abfc', ['synthwave', '80s', 'cyberpunk', 'neon', 'vaporwave', 'retro']],
    ['vinyl-turntable', 'Vinyl Groove Harmonics', 'ANALOG VINYL GROOVE', 'orbital', 2, '#291a16', '#140c0a', '#060403', '#fb923c', '#e2e8f0', '#fdba74', ['vinyl', 'record', 'album', 'spotify', 'music', 'song', 'taylor swift', 'billboard']],
    ['orchestra-strings', 'Harmonic Standing Waves', 'HARMONIC STRINGS', 'spectrum', 2, '#241838', '#110b1c', '#05030a', '#a78bfa', '#fbbf24', '#ddd6fe', ['orchestra', 'piano', 'guitar', 'violin', 'mozart', 'beethoven', 'soundtrack', 'chord']],
    ['pixel-arcade', '8-Bit Retro Grid', 'ARCADE MATRIX', 'processor', 3, '#1e1440', '#0e0921', '#04030c', '#22d3ee', '#f472b6', '#67e8f9', ['nintendo', 'mario', 'zelda', 'minecraft', 'retro game', 'arcade', 'pixel art']],
    ['esports-arena', 'Esports Tournament Grid', 'ESPORTS ARENA', 'arena', 0, '#142042', '#0a1024', '#03050e', '#38bdf8', '#f43f5e', '#93c5fd', ['esports', 'valorant', 'league of legends', 'fortnite', 'gta 6', 'playstation', 'xbox', 'gaming']],
    ['comic-halftone', 'Halftone Pop Matrix', 'GRAPHIC HALFTONE', 'editorial', 2, '#361626', '#1a0a13', '#080306', '#fbbf24', '#38bdf8', '#fde047', ['comic', 'marvel', 'batman', 'spiderman', 'manga', 'superhero', 'illustration']],
    ['origami-folds', 'Low-Poly Geometric Facets', 'POLYHEDRAL FACETS', 'prism', 1, '#14293b', '#091420', '#03080d', '#2dd4bf', '#a78bfa', '#5eead4', ['origami', 'sculpture', 'museum', 'van gogh', 'picasso', 'art', 'painting']],
    ['camera-aperture', 'Optical Shutter Blades', 'OPTICAL APERTURE', 'orbital', 1, '#1d222e', '#0e1118', '#05060a', '#e2e8f0', '#38bdf8', '#cbd5e1', ['photography', 'camera', 'lens', 'sony', 'canon', 'aperture', 'shutter speed']],
    ['podcast-studio', 'Condenser VU Spectrum', 'STUDIO BROADCAST', 'spectrum', 1, '#26142e', '#120917', '#050308', '#fb7185', '#fbbf24', '#fda4af', ['podcast', 'youtube studio', 'microphone', 'interview', 'voiceover', 'audio']],
    ['typography-kinetic', 'Swiss Editorial Grid', 'EDITORIAL TYPOGRAPHY', 'editorial', 0, '#1e2430', '#0f121a', '#05060a', '#f8fafc', '#38bdf8', '#94a3b8', ['typography', 'font', 'logo', 'graphic design', 'ui design', 'branding', 'minimalism']],
  ]),

  ...defineCategory('Sports & Human Performance', [
    ['sports', 'Arena Spotlight & Pitch', 'ARENA MOTION', 'arena', 0, '#1e2b4a', '#0b1224', '#03060c', '#facc15', '#38bdf8', '#fde68a', ['sports', 'stadium', 'athlete', 'championship', 'olympic', 'world cup']],
    ['f1-aerodynamics', 'F1 Wind-Tunnel Flow', 'AERO DOWNFORCE', 'grid-wave', 2, '#331214', '#18080a', '#070304', '#ef4444', '#38bdf8', '#fca5a5', ['formula 1', 'f1', 'verstappen', 'ferrari', 'aerodynamics', 'racing', 'nascar', 'motorsport']],
    ['basketball-shot', 'Court Arc Trajectory', 'PARABOLIC SHOT ARC', 'arena', 1, '#331e0e', '#180e06', '#080502', '#f97316', '#facc15', '#fdba74', ['nba', 'basketball', 'lebron', 'curry', 'dunk', 'three pointer']],
    ['soccer-tactics', 'Pitch Passing Vectors', 'TACTICAL PITCH MATRIX', 'arena', 2, '#0b2e1b', '#05170e', '#020805', '#4ade80', '#facc15', '#86efac', ['soccer', 'football', 'messi', 'ronaldo', 'premier league', 'champions league', 'fifa']],
    ['sprint-track', 'Photo-Finish Sprint Lanes', 'VELOCITY TRACK', 'arena', 3, '#2e1418', '#16090b', '#070304', '#fb7185', '#38bdf8', '#fda4af', ['sprint', 'usain bolt', '100m', 'track and field', 'running', 'fast']],
    ['boxing-ring', 'Arena Corner Floodlights', 'COMBAT ARENA', 'arena', 0, '#2c1118', '#14080b', '#060204', '#f43f5e', '#fbbf24', '#fecdd3', ['boxing', 'ufc', 'mma', 'fight', 'heavyweight', 'knockout', 'wrestling']],
    ['swimming-lanes', 'Hydrodynamic Pool Ripples', 'HYDRODYNAMIC DRAG', 'fluid', 0, '#072c3d', '#041620', '#02080e', '#38bdf8', '#2dd4bf', '#7dd3fc', ['swimming', 'michael phelps', 'pool', 'dive', 'triathlon']],
    ['cycling-peloton', 'Peloton Drafting Power', 'WATTS & AERO DRAG', 'spectrum', 2, '#142938', '#09141d', '#03070b', '#facc15', '#38bdf8', '#fef08a', ['cycling', 'tour de france', 'bicycle', 'bike', 'peloton']],
    ['gym-biomechanics', 'Force Vector Biomechanics', 'BIOMECHANIC VECTORS', 'blueprint', 1, '#1d2233', '#0e111b', '#05060a', '#38bdf8', '#4ade80', '#93c5fd', ['workout', 'gym', 'fitness', 'hypertrophy', 'muscle', 'protein', 'strength', 'crossfit']],
    ['tennis-hawkeye', 'Hawk-Eye Court Trace', 'BALL TRACE VECTOR', 'arena', 2, '#0c292b', '#051416', '#020708', '#84cc16', '#38bdf8', '#bef264', ['tennis', 'wimbledon', 'djokovic', 'alcaraz', 'grand slam', 'pickleball']],
    ['golf-launch', 'Launch Monitor Spin Arc', 'SPIN & CARRY ARC', 'market', 3, '#0b2b1d', '#05160f', '#020805', '#34d399', '#e2e8f0', '#a7f3d0', ['golf', 'pga', 'masters', 'tiger woods', 'swing']],
    ['marathon-pacing', 'VO2 Max & Split Pace', 'ENDURANCE TELEMETRY', 'market', 0, '#1b203d', '#0c0f1f', '#04050c', '#fb923c', '#38bdf8', '#fdba74', ['marathon', 'vo2 max', 'heart rate', 'endurance', 'ironman', 'nutrition']],
  ]),

  ...defineCategory('Architecture, Cities & Engineering', [
    ['skyscraper-blueprints', 'Skyscraper CAD Elevation', 'STRUCTURAL CAD ELEVATION', 'blueprint', 0, '#0e2440', '#061224', '#02060e', '#60a5fa', '#e2e8f0', '#93c5fd', ['skyscraper', 'burj khalifa', 'architecture', 'megaproject', 'tower', 'building', 'structural']],
    ['suspension-bridge', 'Cable-Stayed Span Arcs', 'SUSPENSION TENSION', 'blueprint', 2, '#1e2438', '#0e111c', '#05060b', '#fb923c', '#38bdf8', '#fdba74', ['bridge', 'golden gate', 'engineering wonder', 'steel cable', 'civil engineering']],
    ['bullet-train', 'Maglev Rail Corridor', 'MAGLEV VELOCITY', 'grid-wave', 3, '#0c263b', '#05121f', '#02070d', '#38bdf8', '#facc15', '#7dd3fc', ['shinkansen', 'bullet train', 'maglev', 'high speed rail', 'train', 'locomotive']],
    ['smart-city', 'Urban Traffic LiDAR', 'SMART CITY GRID', 'lattice', 2, '#13213b', '#081020', '#03060d', '#22d3ee', '#fbbf24', '#67e8f9', ['city', 'urban', 'tokyo', 'new york', 'dubai', 'neom', 'traffic', 'infrastructure']],
    ['subway-transit', 'Metro Transit Lines', 'METROPOLITAN TRANSIT', 'neural', 1, '#1a2033', '#0c101b', '#04050b', '#38bdf8', '#fb7185', '#93c5fd', ['subway', 'metro', 'underground', 'london tube', 'tunnel', 'commute']],
    ['tunnel-boring', 'Tunnel Boring Cutterhead', 'SUBSURFACE EXCAVATION', 'chronicle', 2, '#29221a', '#14100c', '#070504', '#f59e0b', '#60a5fa', '#fde68a', ['tunnel', 'boring machine', 'channel tunnel', 'underground city', 'mining']],
    ['geodesic-dome', 'Geodesic Triangulated Shell', 'GEODESIC SHELL', 'prism', 3, '#102938', '#07141e', '#02070d', '#2dd4bf', '#93c5fd', '#99f6e4', ['dome', 'geodesic', 'stadium roof', 'glass structure', 'sphere']],
    ['hyperloop-tube', 'Vacuum Tube Transport', 'VACUUM POD CORRIDOR', 'grid-wave', 1, '#191a3d', '#0b0c20', '#03040d', '#818cf8', '#22d3ee', '#a5b4fc', ['hyperloop', 'vacuum tube', 'futuristic transport', 'jetpack', 'flying car']],
    ['airport-airspace', 'ATC Flight Vector Radar', 'AIRSPACE CONTROL', 'radar', 0, '#0a2436', '#04111c', '#02060c', '#38bdf8', '#4ade80', '#7dd3fc', ['airport', 'flight', 'airline', 'pilot', 'plane', 'air traffic', 'turbulence']],
    ['dam-hydro', 'Hydroelectric Spillway', 'HYDROSTATIC PRESSURE', 'fluid', 0, '#092a38', '#04141d', '#02070c', '#38bdf8', '#2dd4bf', '#bae6fd', ['dam', 'hoover dam', 'hydroelectric', 'reservoir', 'canal', 'panama canal', 'suez']],
    ['warehouse-agv', 'Automated Logistics Floor', 'ROBOTIC FULFILLMENT', 'processor', 2, '#1f2433', '#0e111b', '#04060b', '#fbbf24', '#38bdf8', '#fde68a', ['warehouse', 'automation', 'factory', 'manufacturing', 'gigafactory', 'assembly line']],
    ['brutalist-concrete', 'Monolith Geometric Light', 'MONOLITH ARCHITECT', 'editorial', 3, '#1e2026', '#0f1116', '#050608', '#cbd5e1', '#fb923c', '#e2e8f0', ['concrete', 'brutalist', 'monument', 'skyscraper glass', 'minimalist home']],
  ]),

  ...defineCategory('Food, Culinary & Lifestyle', [
    ['culinary-heat', 'Thermal Maillard Waves', 'CULINARY THERMAL', 'fluid', 2, '#3b1810', '#1d0b07', '#080302', '#fb923c', '#facc15', '#fed7aa', ['cooking', 'chef', 'steak', 'maillard', 'recipe', 'kitchen', 'restaurant', 'pizza', 'pasta']],
    ['coffee-roast', 'Espresso Extraction Bloom', 'EXTRACTION BLOOM', 'orbital', 3, '#2e1d12', '#170e08', '#070402', '#d97706', '#fbbf24', '#fcd34d', ['coffee', 'espresso', 'caffeine', 'barista', 'roast', 'matcha', 'tea']],
    ['molecular-gastro', 'Culinary Emulsion Spheres', 'MOLECULAR GASTRONOMY', 'helix', 2, '#1a2738', '#0c131d', '#04060b', '#22d3ee', '#f472b6', '#bae6fd', ['sugar', 'chocolate', 'fermentation', 'sourdough', 'baking', 'ice cream', 'michelin']],
    ['luxury-watch', 'Mechanical Tourbillon', 'HOROLOGY ESCAPEMENT', 'chronicle', 0, '#292218', '#14100b', '#060503', '#fbbf24', '#e2e8f0', '#fde68a', ['watch', 'rolex', 'mechanical watch', 'luxury', 'tourbillon', 'craftsmanship']],
    ['fashion-weave', 'Carbon & Silk Loom Weave', 'TEXTILE WEAVE', 'lattice', 1, '#261830', '#120b18', '#060308', '#f472b6', '#cbd5e1', '#fbcfe8', ['fashion', 'clothing', 'fabric', 'silk', 'denim', 'style', 'design']],
    ['interior-minimal', 'Architectural Louver Light', 'DAYLIGHT LOUVERS', 'editorial', 1, '#24221e', '#12110f', '#060504', '#fde68a', '#94a3b8', '#f1f5f9', ['interior design', 'apartment', 'tiny house', 'furniture', 'decor', 'minimalist']],
    ['sneaker-drop', '3D Footwear Cushion Grid', 'SOLE GEOMETRY', 'blueprint', 3, '#1e1b38', '#0e0d1e', '#04040b', '#38bdf8', '#fb7185', '#93c5fd', ['sneaker', 'nike', 'adidas', 'shoe', 'running shoe', 'streetwear']],
    ['perfume-notes', 'Aroma Chord Pyramid', 'FRAGRANCE PYRAMID', 'prism', 0, '#2b1929', '#140b14', '#060306', '#e879f9', '#fbbf24', '#f5d0fe', ['perfume', 'scent', 'cologne', 'fragrance', 'smell', 'taste']],
    ['garden-botany', 'Phyllotaxis Botanical Spiral', 'BOTANICAL PHYLLOTAXIS', 'orbital', 2, '#0c2b1c', '#05160e', '#020805', '#4ade80', '#facc15', '#86efac', ['plant', 'garden', 'flower', 'seed', 'farming', 'agriculture', 'mushroom', 'fungi']],
    ['aquarium-zen', 'Koi Pond Ripples', 'ZEN RIPPLE MATRIX', 'fluid', 1, '#092930', '#041418', '#020709', '#2dd4bf', '#fb923c', '#99f6e4', ['aquarium', 'zen', 'japan', 'kyoto', 'japanese', 'calm', 'pet', 'cat', 'dog']],
    ['camp-nightsky', 'Campfire Ember Sky', 'NIGHT EXPEDITION', 'orbital', 0, '#1e1b33', '#0f0d1b', '#05040a', '#fb923c', '#93c5fd', '#fed7aa', ['travel', 'camping', 'hiking', 'mountain', 'everest', 'adventure', 'hotel', 'flight hack']],
    ['editorial', 'Editorial Briefing Grid', 'VISUAL BRIEFING', 'editorial', 0, '#1e293b', '#0f172a', '#060911', '#60a5fa', '#94a3b8', '#e2e8f0', ['editorial', 'briefing', 'explainer', 'facts', 'summary', 'guide']],
  ]),

  ...defineCategory('Education, Math & Puzzles', [
    ['math-fibonacci', 'Fibonacci Golden Spiral', 'GOLDEN RATIO SPIRAL', 'chronicle', 1, '#1d1c3d', '#0e0d20', '#04040c', '#fbbf24', '#60a5fa', '#fde68a', ['math', 'fibonacci', 'golden ratio', 'pi', 'geometry', 'number', 'equation']],
    ['calculus-curves', 'Phase Portrait Curves', 'DIFFERENTIAL PHASE', 'grid-wave', 0, '#0c253d', '#051220', '#02070d', '#38bdf8', '#a78bfa', '#7dd3fc', ['calculus', 'derivative', 'integral', 'euler', 'graph', 'function']],
    ['fractal-mandelbrot', 'Recursive Fractal Bloom', 'FRACTAL RECURSION', 'prism', 2, '#24133d', '#11091f', '#05030b', '#c084fc', '#22d3ee', '#e9d5ff', ['fractal', 'mandelbrot', 'infinity', 'chaos theory', 'butterfly effect']],
    ['prime-ulam', 'Prime Ulam Sieve', 'PRIME SPIRAL SIEVE', 'processor', 1, '#0f243b', '#07111e', '#02060c', '#4ade80', '#38bdf8', '#86efac', ['prime number', 'cryptography', 'puzzling', 'riddle', 'paradox']],
    ['probability-bell', 'Gaussian Bell Distribution', 'STATISTICAL CURVE', 'market', 1, '#10263b', '#071220', '#02070d', '#38bdf8', '#34d399', '#7dd3fc', ['probability', 'statistics', 'odds', 'luck', 'bayes', 'casino', 'poker']],
    ['physics-pendulum', 'Coupled Harmonic Pendulum', 'HARMONIC OSCILLATOR', 'spectrum', 2, '#182140', '#0b1022', '#04050e', '#fbbf24', '#38bdf8', '#fde68a', ['physics', 'pendulum', 'momentum', 'inertia', 'gravity', 'thermodynamics', 'kinetic']],
    ['optics-prism', 'Spectral Prism Dispersion', 'OPTICAL DISPERSION', 'prism', 0, '#1a183b', '#0c0b1f', '#04040c', '#f472b6', '#38bdf8', '#e0f2fe', ['light', 'prism', 'rainbow', 'color', 'vision', 'eye', 'mirror', 'reflection']],
    ['magnet-flux', 'Dipole Magnetic Field', 'MAGNETIC FLUX LINES', 'orbital', 2, '#0e2340', '#061122', '#02060e', '#60a5fa', '#fb7185', '#93c5fd', ['magnet', 'magnetic', 'compass', 'earth core', 'electromagnet', 'superconductor']],
    ['thermodynamics', 'Entropy Kinetic Gas Lattice', 'THERMAL ENTROPY', 'lattice', 3, '#331714', '#180b09', '#070303', '#fb923c', '#38bdf8', '#fdba74', ['entropy', 'heat', 'cold', 'absolute zero', 'kelvin', 'pressure', 'steam']],
    ['language-roots', 'Etymology Constellation', 'LINGUISTIC ROOTS', 'neural', 0, '#1e203d', '#0e1021', '#04050d', '#38bdf8', '#fbbf24', '#bae6fd', ['language', 'english', 'word', 'etymology', 'alphabet', 'translation', 'slang']],
    ['atlas-globe', 'Great-Circle Cartography', 'GEODESIC PROJECTION', 'orbital', 1, '#092838', '#04141f', '#02070d', '#2dd4bf', '#60a5fa', '#5eead4', ['geography', 'country', 'border', 'island', 'map', 'continent', 'capital']],
    ['trivia-spotlight', 'Quiz Spotlight Stage', 'TRIVIA BRIEFING', 'arena', 0, '#221542', '#100a22', '#04030e', '#facc15', '#38bdf8', '#fef08a', ['quiz', 'trivia', 'test', 'myth', 'debunked', 'fun fact', 'did you know']],
  ]),

  ...defineCategory('Social Virality, Creator & Mysteries', [
    ['viral-hook', 'Retention Hook Telemetry', 'AUDIENCE RETENTION', 'market', 0, '#1e1642', '#0e0a24', '#04030f', '#38bdf8', '#f472b6', '#93c5fd', ['youtube', 'shorts', 'reels', 'viral', 'hook', 'mrbeast', 'creator', 'views']],
    ['algorithm-feed', 'Feed Recommendation Web', 'RECOMMENDATION ENGINE', 'neural', 1, '#142042', '#091024', '#03050e', '#f43f5e', '#38bdf8', '#fda4af', ['algorithm', 'for you page', 'engagement', 'watch time', 'monetization']],
    ['unsolved-mystery', 'Evidence Investigation Board', 'INVESTIGATION DOSSIER', 'lattice', 2, '#2b1618', '#140a0c', '#060304', '#ef4444', '#fbbf24', '#fca5a5', ['mystery', 'unsolved', 'disappearance', 'bermuda triangle', 'strange', 'weird']],
    ['urban-legend', 'Night Flashlight Fog', 'NOCTURNAL ENIGMA', 'radar', 3, '#111c29', '#080e16', '#020408', '#94a3b8', '#38bdf8', '#cbd5e1', ['scary', 'creepy', 'ghost', 'haunted', 'paranormal', 'backrooms', 'horror']],
    ['true-crime-files', 'Case Audio Forensics', 'FORENSIC TIMELINE', 'spectrum', 3, '#2b1218', '#15080b', '#060204', '#fb7185', '#94a3b8', '#fecdd3', ['true crime', 'detective', 'fbi', 'heist', 'robbery', 'prison', 'escape', 'conspiracy']],
    ['paradox-loop', 'Infinity Mobius Loop', 'TEMPORAL PARADOX', 'orbital', 3, '#1f1540', '#0e0a21', '#04030c', '#a78bfa', '#22d3ee', '#c4b5fd', ['time travel', 'paradox', 'grandfather paradox', 'multiverse', 'dimension', 'loop']],
    ['hidden-bunker', 'Vault Blast Door', 'CLASSIFIED BUNKER', 'chronicle', 2, '#1f2621', '#0f1310', '#050705', '#84cc16', '#f59e0b', '#bef264', ['bunker', 'doomsday', 'vault', 'area 51', 'secret base', 'underground']],
    ['optical-glitch', 'Chromatic Scanline Glitch', 'SIGNAL ARTIFACT', 'grid-wave', 3, '#291238', '#13081c', '#050209', '#22d3ee', '#f43f5e', '#67e8f9', ['glitch', 'matrix', 'mandela effect', 'lost media', 'internet mystery', 'cicada 3301']],
    ['treasure-sonar', 'Side-Scan Wreck Sonar', 'WRECK SONAR SCAN', 'radar', 1, '#08292b', '#041416', '#010708', '#2dd4bf', '#fbbf24', '#5eead4', ['treasure', 'titanic', 'shipwreck', 'gold mine', 'pirate treasure', 'atlantis']],
    ['secret-vault', 'Combination Lock Dial', 'CIPHER LOCK MECHANISM', 'chronicle', 0, '#241e18', '#120f0c', '#060504', '#fbbf24', '#cbd5e1', '#fde68a', ['vault', 'safe', 'secret', 'hidden', 'forbidden', 'banned', 'illegal']],
    ['treasure-compass', 'Expedition Latitude Grid', 'EXPEDITION TELEMETRY', 'blueprint', 0, '#16262e', '#0b1318', '#04070a', '#fbbf24', '#2dd4bf', '#fde68a', ['expedition', 'amazon jungle', 'sahara', 'island', 'survival', 'lost city']],
    ['midnight-noir', 'Noir Venetian Shadows', 'NOIR BRIEFING', 'editorial', 2, '#181c26', '#0b0d14', '#030407', '#94a3b8', '#fbbf24', '#cbd5e1', ['mafia', 'detective story', '1920s', 'noir', 'scandal', 'dark secret']],
  ]),
] as const satisfies readonly BackgroundPreset[];

export const BACKGROUND_CATALOG: readonly BackgroundPreset[] = CATALOG_LIST;

export type CatalogMotifId = (typeof CATALOG_LIST)[number]['id'];

export const VALID_MOTIF_SET = new Set<string>(CATALOG_LIST.map((item) => item.id));

const PRESET_MAP = new Map<string, BackgroundPreset>(
  CATALOG_LIST.map((item) => [item.id, item]),
);

const DEFAULT_PRESET = PRESET_MAP.get('editorial')!;

export function getBackgroundPreset(id?: string): BackgroundPreset {
  if (!id) return DEFAULT_PRESET;
  return PRESET_MAP.get(id) ?? DEFAULT_PRESET;
}

export const BACKGROUND_CATEGORIES: Array<{
  category: string;
  items: BackgroundPreset[];
}> = (() => {
  const map = new Map<string, BackgroundPreset[]>();
  for (const item of CATALOG_LIST) {
    const bucket = map.get(item.category);
    if (bucket) {
      bucket.push(item);
    } else {
      map.set(item.category, [item]);
    }
  }
  return Array.from(map.entries()).map(([category, items]) => ({ category, items }));
})();

export function matchBestMotifForText(text: string): CatalogMotifId {
  const lower = (text || '').toLowerCase();
  if (!lower.trim()) return 'editorial';

  let bestId: CatalogMotifId = 'editorial';
  let bestScore = 0;

  for (const preset of CATALOG_LIST) {
    if (preset.id === 'editorial') continue;
    let score = 0;
    for (const kw of preset.keywords) {
      if (kw.length <= 3) {
        const re = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (re.test(lower)) score += 3;
      } else if (lower.includes(kw)) {
        score += kw.includes(' ') ? 6 : 4;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = preset.id;
    }
  }

  return bestId;
}
