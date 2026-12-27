/**
 * Animation packages (roadmap 7.5; S-A13 Export, S-A14 Import): one `.showsteward-anim` file that
 * carries animations and the media and fonts they use. format.ts reads and writes the file and checks
 * it (font-info.ts reads what a font file says of its licence);
 * packages.ts exports from the animation library and imports into it through the media library.
 */
export {
  ANIMATION_SHAPE,
  animationEntry,
  assetsUsed,
  checkStored,
  codeKind,
  entryNameProblem,
  faceFamily,
  faceKey,
  facesUsed,
  fontEntry,
  manifestText,
  MANIFEST_ENTRY,
  measure,
  mediaEntry,
  openContents,
  openPackage,
  PACKAGE_REFUSALS,
  parseJson,
  readDirectory,
  readText,
  withFaces,
  writePackage,
  type ContainerRefusals,
  type ContainerShape,
  type ContentsList,
  type OpenedContents,
  type OpenedFont,
  type OpenedMedia,
  type OpenedPackage,
  type PackageEntry,
  type PackageSink,
  type Read as ContainerRead,
  type WriteEntry,
} from "./format.js";
export { createImportLine, type ImportLine } from "./import-line.js";
export { fontInfo, licenceFromText, type FontInfo } from "./font-info.js";
export {
  AnimationPackagesError,
  cleanText,
  createAnimationPackages,
  exportName,
  freeName,
  IMPORT_CANCELLED,
  undoneReason,
  type AddContentsInput,
  type AddContentsResult,
  type AnimationPackages,
  type AnimationPackagesDeps,
  type CollectedContents,
  type PackageExportInput,
} from "./packages.js";
