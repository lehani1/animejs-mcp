import { fileURLToPath } from 'node:url';

export const fallbackFontPath = fileURLToPath(new URL('../../fonts/LiberationSans-Regular.ttf', import.meta.url));
