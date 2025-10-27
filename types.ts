// Removed incorrect import of 'React' as it's not a named export and not used in this file.

export enum ImageSource {
  GEMINI_IMAGEN = 'Imagen 4.0',
  GEMINI_FLASH_IMAGE = 'Gemini Flash (Fallback)',
}

export enum VisualStyle {
  DEFAULT = 'Default',
  PHOTOREALISTIC = 'Photorealistic',
  ANIME = 'Anime',
  WATERCOLOR = 'Watercolor',
  CYBERPUNK = 'Cyberpunk',
  VINTAGE_COMIC_BOOK = 'Vintage Comic Book',
  OIL_PAINTING = 'Oil Painting',
  PIXEL_ART = 'Pixel Art',
  REALISTIC = 'Realistic', // New style
  NATURAL = 'Natural',     // New style
  PHOTOGRAPHY = 'Photography', // New style
  CINEMATIC = 'Cinematic',   // New style
}

export enum AspectRatio {
  ASPECT_RATIO_1_1 = '1:1',
  ASPECT_RATIO_3_4 = '3:4',
  ASPECT_RATIO_4_3 = '4:3',
  ASPECT_RATIO_9_16 = '9:16',
  ASPECT_RATIO_16_9 = '16:9',
}

export enum ImageQuality {
  STANDARD = 'STANDARD',
  HIGH = 'HIGH',
}

export enum BatchNamingOption {
  TIMESTAMP = 'Timestamp',
  FIRST_PROMPT = 'First Prompt',
  GENERIC = 'Generic', // New: Simple 'generated_images.zip'
}

export interface GeneratedImage {
  id: string;
  prompt: string;
  base64Data: string;
  source: ImageSource;
  generationTimeMs?: number; // Added field for generation time
  error?: string;
}

export interface ImageGenerationRequest {
  id: string;
  prompt: string;
  style: string; // Added for retry
  aspectRatio: AspectRatio; // Added for retry
  quality: ImageQuality; // Added for retry
  imageResult?: GeneratedImage;
  status: 'pending' | 'generating_primary' | 'generating_fallback' | 'success' | 'failed';
  errorMessage?: string;
  currentGenerationTimeMs?: number; // New: Elapsed time during generation
  intervalId?: number; // New: To store setInterval ID for cleanup
  progress?: number; // New: Simulated progress for the UI (0-100)
}