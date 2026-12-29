/** The file last chosen to import (the open dialog's answer, which an address can't carry) and the folder it was asked to go in. */
import { BASE_FOLDER } from "@showsteward/protocol";
import type { PackageOpened } from "../../bridge/packages-api.js";

let opened: PackageOpened | null = null;
let folder: string = BASE_FOLDER;

export const openedPackage = (): PackageOpened | null => opened;
export const setOpenedPackage = (next: PackageOpened | null): void => void (opened = next);

export const importFolder = (): string => folder;
export const setImportFolder = (next: string): void => void (folder = next);
