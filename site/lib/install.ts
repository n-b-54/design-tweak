export const PACKAGE = "design-tweak";

export const INSTALL = {
  npm: { bin: "npm", verb: " install", flag: " -D" },
  pnpm: { bin: "pnpm", verb: " add", flag: " -D" },
  yarn: { bin: "yarn", verb: " add", flag: " -D" },
  bun: { bin: "bun", verb: " add", flag: " -d" },
};

export type PackageManager = keyof typeof INSTALL;

export function installText(pm: PackageManager) {
  const { bin, verb, flag } = INSTALL[pm];
  return `${bin}${verb}${flag} ${PACKAGE}`;
}
