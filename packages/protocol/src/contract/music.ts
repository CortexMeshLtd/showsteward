/** The app's contract, one subject: Music (milestones M9 and M13): the player, the library, Plex, music websites and what other apps play. Joined in app-contract.ts. */
import { defineMethod, defineTopic } from "../contract.js";
import {
  musicAddedSchema,
  musicAlbumPageSchema,
  musicAlbumParamsSchema,
  musicAlbumsParamsSchema,
  musicAlbumsSchema,
  musicArtistPageSchema,
  musicArtistParamsSchema,
  musicArtistsParamsSchema,
  musicArtistsSchema,
  musicControlParamsSchema,
  musicExcludedPageSchema,
  musicExcludedSchema,
  musicExcludeParamsSchema,
  musicFavouriteParamsSchema,
  musicFavouritesParamsSchema,
  musicFolderAddParamsSchema,
  musicFolderPageSchema,
  musicFolderParamsSchema,
  musicLabelParamsSchema,
  musicLeaveOutParamsSchema,
  musicLibraryChangedSchema,
  musicListenPlayerSchema,
  musicMissingFindParamsSchema,
  musicMissingFoundSchema,
  musicMissingGroupParamsSchema,
  musicMissingSchema,
  musicModeParamsSchema,
  musicNoteParamsSchema,
  musicOutcomeSchema,
  musicOutputSchema,
  musicOverviewSchema,
  musicPlaylistAddParamsSchema,
  musicPlaylistCreatedSchema,
  musicPlaylistCreateParamsSchema,
  musicPlaylistExportedSchema,
  musicPlaylistExportParamsSchema,
  musicPlaylistImportedSchema,
  musicPlaylistImportParamsSchema,
  musicPlaylistMoveParamsSchema,
  musicPlaylistPageParamsSchema,
  musicPlaylistPageSchema,
  musicPlaylistRemoveParamsSchema,
  musicPlaylistRenameParamsSchema,
  musicPlaylistsSchema,
  musicPlaylistTargetSchema,
  musicPlayParamsSchema,
  musicQueueAddParamsSchema,
  musicQueueKeysParamsSchema,
  musicQueueMoveParamsSchema,
  musicQueueSchema,
  musicRepairParamsSchema,
  musicRoutingSchema,
  musicSearchParamsSchema,
  musicSearchSchema,
  musicSeekParamsSchema,
  musicSettingsChangeSchema,
  musicSettingsSchema,
  musicSourcesSchema,
  musicSourceTargetSchema,
  musicStarterParamsSchema,
  musicStateSchema,
  musicTestToneParamsSchema,
  musicSongsParamsSchema,
  musicTracksPageSchema,
  musicTracksParamsSchema,
  musicVodParamsSchema,
  musicVodSourceParamsSchema,
  otherAppsChangeSchema,
  otherAppsStateSchema,
  plexLibrariesParamsSchema,
  plexOptionsParamsSchema,
  plexServerParamsSchema,
  plexStateSchema,
  webPlayerReportSchema,
  webPlayerSiteAddParamsSchema,
  webPlayerSiteParamsSchema,
  webPlayerStateSchema,
} from "../music.js";
import { webSoundLinksSchema, webSoundOfferParamsSchema, webSoundReceiverParamsSchema } from "../web-player.js";
import { z } from "zod";

const noParams = z.object({});

export const musicMethods = {
  /** X-04 "Remove this server": its tracks leave the library; the Plex sign-in is kept, so another server can be chosen. Nothing changes on Plex. */
  "plex.removeServer": defineMethod({ params: noParams, result: z.null() }),
  // "ShowSteward Music" in OBS (S-05, S-M13, D-18; gap fixes 2026-12-22). Each answers once OBS has been read again.
  /** S-05's Check again: OBS is read now, then the same as `music.getRouting`. */
  "music.checkSource": defineMethod({ params: noParams, result: musicRoutingSchema }),
  /** S-05's Remove from OBS: out of every scene. Its absence is not a fault until it is put back. */
  "music.removeSource": defineMethod({ params: noParams, result: musicOutcomeSchema }),
  /** "Not in this scene": a new scene, or one it was taken out of, that the music is not for. Changes nothing in OBS. */
  "music.leaveOutScene": defineMethod({ params: musicLeaveOutParamsSchema, result: musicOutcomeSchema }),
  /** S-M13: which of OBS's six audio tracks it feeds, to keep it off Twitch's VOD track. Read back from OBS. */
  "music.setTracks": defineMethod({ params: musicTracksParamsSchema, result: musicOutcomeSchema }),
  "music.excludeFromVods": defineMethod({ params: musicVodParamsSchema, result: musicOutcomeSchema }),
  "music.putInVods": defineMethod({ params: musicVodSourceParamsSchema, result: musicOutcomeSchema }),
  /** S-M10: switches ShowSteward's starter music on or off. Off takes its tracks out of the library and keeps nothing of the streamer's; on puts them back as they were. Its state is on `musicLibrary.sources`. */
  "musicLibrary.setStarter": defineMethod({ params: musicStarterParamsSchema, result: z.null() }),
  // ---- Music (milestone M9, decision record 50; music.ts). What is playing: D-15, the player bar, K-04. ----
  /** Also on the `music.state` topic. */
  "music.get": defineMethod({ params: noParams, result: musicStateSchema }),
  /** Play, pause, stop, next, previous. While the web player has the sound, play, pause and skip go to it. */
  "music.control": defineMethod({ params: musicControlParamsSchema, result: z.null() }),
  "music.seek": defineMethod({ params: musicSeekParamsSchema, result: z.null() }),
  "music.setVolume": defineMethod({ params: z.object({ output: musicOutputSchema, fraction: z.number().min(0).max(1) }), result: z.null() }),
  /** Shuffle, repeat, and S-M01 "Send music to stream". */
  "music.setMode": defineMethod({ params: musicModeParamsSchema, result: z.null() }),
  /** Plays these now: one track leaves the queue alone; more replace it. */
  "music.play": defineMethod({ params: musicPlayParamsSchema, result: musicOutcomeSchema }),
  // D-16, S-M06: the queue. Also on `music.queue`.
  "music.getQueue": defineMethod({ params: noParams, result: musicQueueSchema }),
  "music.queueAdd": defineMethod({ params: musicQueueAddParamsSchema, result: musicAddedSchema }),
  "music.queueMove": defineMethod({ params: musicQueueMoveParamsSchema, result: z.null() }),
  "music.queueRemove": defineMethod({ params: musicQueueKeysParamsSchema, result: z.null() }),
  /** Undo of `music.queueRemove`: each back in its place, with who asked for it. */
  "music.queueRestore": defineMethod({ params: musicQueueKeysParamsSchema, result: z.null() }),
  "music.queueClear": defineMethod({ params: noParams, result: z.null() }),
  /** "Save as playlist". */
  "music.queueSave": defineMethod({ params: z.object({ name: musicPlaylistCreateParamsSchema.shape.name }), result: musicPlaylistCreatedSchema }),
  // S-M05: playlists, kept by ShowSteward or on the Plex server. The list is also on `music.playlists`.
  "music.getPlaylists": defineMethod({ params: noParams, result: musicPlaylistsSchema }),
  "music.getPlaylist": defineMethod({ params: musicPlaylistPageParamsSchema, result: musicPlaylistPageSchema }),
  "music.playlistCreate": defineMethod({ params: musicPlaylistCreateParamsSchema, result: musicPlaylistCreatedSchema }),
  "music.playlistRename": defineMethod({ params: musicPlaylistRenameParamsSchema, result: z.null() }),
  "music.playlistDelete": defineMethod({ params: musicPlaylistTargetSchema, result: z.null() }),
  /** Undo of `music.playlistDelete` for one of the streamer's own: the same id, so rules, decks and the start of the stream find it. */
  "music.playlistRestore": defineMethod({ params: musicPlaylistTargetSchema, result: z.null() }),
  "music.playlistAdd": defineMethod({ params: musicPlaylistAddParamsSchema, result: musicAddedSchema }),
  "music.playlistRemove": defineMethod({ params: musicPlaylistRemoveParamsSchema, result: z.null() }),
  "music.playlistMove": defineMethod({ params: musicPlaylistMoveParamsSchema, result: z.null() }),
  /** The path comes from the window process's own dialog, never from a page. */
  "music.playlistExport": defineMethod({ params: musicPlaylistExportParamsSchema, result: musicPlaylistExportedSchema }),
  "music.playlistImport": defineMethod({ params: musicPlaylistImportParamsSchema, result: musicPlaylistImportedSchema }),
  // S-M11 to S-M13: settings (also on `music.settings`) and where the music goes (also on `music.routing`).
  "music.getSettings": defineMethod({ params: noParams, result: musicSettingsSchema }),
  /** Only the parts given change. */
  "music.setSettings": defineMethod({ params: musicSettingsChangeSchema, result: musicSettingsSchema }),
  /** S-M18 "Exclude", "Put back" and Undo. Music goes on to the next track only when the one excluded is playing. */
  "music.exclude": defineMethod({ params: musicExcludeParamsSchema, result: musicExcludedSchema }),
  /** S-M11 "Show it now": the now-playing widget on the overlay, with what is playing or a sample. */
  "music.showCard": defineMethod({ params: noParams, result: musicOutcomeSchema }),
  "music.getRouting": defineMethod({ params: noParams, result: musicRoutingSchema }),
  /** Makes "ShowSteward Music" in OBS, puts it right, and adds it to the scenes named. */
  "music.repairSource": defineMethod({ params: musicRepairParamsSchema, result: musicOutcomeSchema }),
  /** S-M13 "Play a test tone", through one output. */
  "music.testTone": defineMethod({ params: musicTestToneParamsSchema, result: musicOutcomeSchema }),
  // S-M01 to S-M04, S-M07: the library. `music.libraryChanged` says when to ask again.
  "musicLibrary.overview": defineMethod({ params: noParams, result: musicOverviewSchema }),
  "musicLibrary.songs": defineMethod({ params: musicSongsParamsSchema, result: musicTracksPageSchema }),
  "musicLibrary.artists": defineMethod({ params: musicArtistsParamsSchema, result: musicArtistsSchema }),
  "musicLibrary.artist": defineMethod({ params: musicArtistParamsSchema, result: musicArtistPageSchema }),
  "musicLibrary.albums": defineMethod({ params: musicAlbumsParamsSchema, result: musicAlbumsSchema }),
  "musicLibrary.album": defineMethod({ params: musicAlbumParamsSchema, result: musicAlbumPageSchema }),
  "musicLibrary.search": defineMethod({ params: musicSearchParamsSchema, result: musicSearchSchema }),
  "musicLibrary.favourites": defineMethod({ params: musicFavouritesParamsSchema, result: musicTracksPageSchema }),
  "musicLibrary.setFavourite": defineMethod({ params: musicFavouriteParamsSchema, result: z.null() }),
  /** S-M18: the tracks that never play by themselves. `music.exclude` changes them. */
  "musicLibrary.excluded": defineMethod({ params: musicFavouritesParamsSchema, result: musicExcludedPageSchema }),
  // S-M02, S-M10: folders, Plex libraries and sites with their labels and notes. The list is also on `music.sources`.
  "musicLibrary.sources": defineMethod({ params: noParams, result: musicSourcesSchema }),
  /** The path comes from the window process's own dialog, never from a page. */
  "musicLibrary.addFolder": defineMethod({ params: musicFolderAddParamsSchema, result: musicOutcomeSchema }),
  /** "Use this folder": opens and watches a folder that waits since it came with a backup (`held`). */
  "musicLibrary.useFolder": defineMethod({ params: musicSourceTargetSchema, result: z.null() }),
  /** Stops watching it. No file is touched. */
  "musicLibrary.removeFolder": defineMethod({ params: musicSourceTargetSchema, result: z.null() }),
  "musicLibrary.folder": defineMethod({ params: musicFolderParamsSchema, result: musicFolderPageSchema }),
  /** "Scan now": one folder, or all of them. */
  "musicLibrary.scan": defineMethod({ params: z.object({ id: musicSourceTargetSchema.shape.id.optional() }), result: z.null() }),
  "musicLibrary.setLabel": defineMethod({ params: musicLabelParamsSchema, result: z.null() }),
  "musicLibrary.setNote": defineMethod({ params: musicNoteParamsSchema, result: z.null() }),
  // S-M15: files that are no longer where they were.
  "musicLibrary.missing": defineMethod({ params: noParams, result: musicMissingSchema }),
  "musicLibrary.lookAgain": defineMethod({ params: noParams, result: z.null() }),
  /** Where they are now: the suggestion, or a path from the window process's own dialog. */
  "musicLibrary.findMissing": defineMethod({ params: musicMissingFindParamsSchema, result: musicMissingFoundSchema }),
  /** Takes them out of the library and its playlists. No file is deleted. */
  "musicLibrary.removeMissing": defineMethod({ params: musicMissingGroupParamsSchema, result: z.null() }),
  // S-M08, S-M09: Plex. The state is also on `plex.state`; it never holds a token.
  "plex.get": defineMethod({ params: noParams, result: plexStateSchema }),
  "plex.signIn": defineMethod({ params: noParams, result: plexStateSchema }),
  "plex.cancelSignIn": defineMethod({ params: noParams, result: z.null() }),
  "plex.signOut": defineMethod({ params: noParams, result: z.null() }),
  "plex.findServers": defineMethod({ params: noParams, result: plexStateSchema }),
  "plex.useServer": defineMethod({ params: plexServerParamsSchema, result: musicOutcomeSchema }),
  /** The whole list of libraries to include; the others are left out. */
  "plex.setLibraries": defineMethod({ params: plexLibrariesParamsSchema, result: z.null() }),
  "plex.sync": defineMethod({ params: noParams, result: z.null() }),
  "plex.retry": defineMethod({ params: noParams, result: z.null() }),
  "plex.setOptions": defineMethod({ params: plexOptionsParamsSchema, result: z.null() }),
  // S-M10 "What another app is playing": on the now-playing widget, and in the mixer's Music while that is on. Also on `otherApps.state`.
  "otherApps.get": defineMethod({ params: noParams, result: otherAppsStateSchema }),
  "otherApps.set": defineMethod({ params: otherAppsChangeSchema, result: otherAppsStateSchema }),
  /** "Add an app": which apps are playing something now. */
  "otherApps.look": defineMethod({ params: noParams, result: otherAppsStateSchema }),
  // S-M17: the web player. The panel itself is the window process's. Also on `webPlayer.state`.
  "webPlayer.get": defineMethod({ params: noParams, result: webPlayerStateSchema }),
  "webPlayer.setOn": defineMethod({ params: z.object({ on: z.boolean() }), result: webPlayerStateSchema }),
  /** Refuses an address that isn't a secure public website's, and says why. */
  "webPlayer.addSite": defineMethod({ params: webPlayerSiteAddParamsSchema, result: musicOutcomeSchema }),
  "webPlayer.removeSite": defineMethod({ params: webPlayerSiteParamsSchema, result: z.null() }),
  /** From the window process only; never offered to pages. */
  "webPlayer.report": defineMethod({ params: webPlayerReportSchema, result: z.null() }),
  /** From the window process only: its offer for one of `webPlayer.links`. */
  "webPlayer.linkOffer": defineMethod({ params: webSoundOfferParamsSchema, result: z.null() }),
  /**
   * A receiver of its sound that has no connection to the overlay server. Never offered to pages. Only the hands-on suite
   * calls it, to hear what the music page would (tests/plan/support/web-site.ts), so a search of the app finds no caller.
   */
  "webPlayer.receiver": defineMethod({ params: webSoundReceiverParamsSchema, result: z.null() }),
};

export const musicTopics = {
  /** What is playing, after every change (not every second); the current state arrives first on subscribe. */
  "music.state": defineTopic({ payload: musicStateSchema }),
  /** The queue and what has played; the current state arrives first on subscribe. */
  "music.queue": defineTopic({ payload: musicQueueSchema }),
  /** The playlists; the current list arrives first on subscribe. */
  "music.playlists": defineTopic({ payload: musicPlaylistsSchema }),
  /** S-M11, S-M12 and S-M13's settings; they arrive first on subscribe. */
  "music.settings": defineTopic({ payload: musicSettingsSchema }),
  /** S-M13: the music source in OBS and the app's own player; arrives first on subscribe. */
  "music.routing": defineTopic({ payload: musicRoutingSchema }),
  /** For the window process only, never a page: the address its hidden Listen player should have open, or null. Arrives first on subscribe. */
  "music.listenPlayer": defineTopic({ payload: musicListenPlayerSchema }),
  /** Folders, Plex libraries and sites, with scans as they go; the list arrives first on subscribe. */
  "music.sources": defineTopic({ payload: musicSourcesSchema }),
  /** The library's contents changed: open lists ask again. */
  "music.libraryChanged": defineTopic({ payload: musicLibraryChangedSchema }),
  /** Plex's sign-in, server and libraries; arrives first on subscribe. */
  "plex.state": defineTopic({ payload: plexStateSchema }),
  /** What another app is playing; arrives first on subscribe. */
  "otherApps.state": defineTopic({ payload: otherAppsStateSchema }),
  /** The web player; arrives first on subscribe. */
  "webPlayer.state": defineTopic({ payload: webPlayerStateSchema }),
  /** Which music pages get the web player's sound now; for the window process, which sends it. Arrives first on subscribe. */
  "webPlayer.links": defineTopic({ payload: webSoundLinksSchema }),
};
