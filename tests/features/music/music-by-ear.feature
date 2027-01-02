Feature: The music, heard by a person

  @by-hand @36a/album-heard-in-obs @36a/real-obs-music-page @36a/alert-lowers-music @music/hear-the-real-tone @music/deleted-in-a-real-obs @to-build
  Scenario: My music in a real OBS
    Given "ShowSteward Music" is in a real OBS, with its mixer in view
    When I play an album
    Then I hear it, and the meter of "ShowSteward Music" moves in OBS
    And the music check in Diagnostics passes, and says that the music in OBS is connected
    When I send a test alert that has a sound
    Then the music dips smoothly while it plays, and I hear the alert clearly
    When I press "Play a test tone"
    Then I hear a soft tone, and the meter of "ShowSteward Music" moves in OBS
    And the page says "It reached OBS"
    When I delete "ShowSteward Music" in OBS
    And I press "Put it back"
    Then it is in the scenes it was heard in, at the volume it had in the mixer

  @by-hand @36a/scene-inside-scene @to-build
  Scenario: A scene inside another scene doesn't double the music
    Given a scene with "ShowSteward Music" is inside another scene that has it too
    When I record a minute of music in OBS
    Then the music is in the recording once, at its usual volume

  @by-hand @36a/crossfade-no-gap @36a/no-crossfade-no-silence @36a/replaygain-from-first-note @36a/hour-of-music @to-build
  Scenario: An hour of my own music, one track into the next
    Given I am listening to OBS, and "Loudness levelling" is on
    And a track my tagger has measured is between two that it hasn't
    When "Crossfade" is set to "5 s" and a track runs to its end
    Then it fades out as the next one fades in, with no gap
    And the measured one is as loud as the others from its first note, with no jump a few seconds in
    When I turn off "Crossfade" and a track runs to its end
    Then the next one starts as the last ends, with no silence between them
    And I hear the same through "Listen in ShowSteward"
    When I turn on "Crossfade" and listen for an hour
    Then there are no clicks, no gaps and no jumps in volume

  @by-hand @36a/monitoring-heard-once @36a/headphones-unplugged @36a/every-window-closed @36a/one-player-in-windows @to-build
  Scenario: The music in my own headphones
    Given music is playing in OBS, and OBS's monitoring device is my headphones
    When I choose "Listen through OBS monitoring"
    Then I hear the music in my headphones once, not twice
    When I choose "Listen in ShowSteward", with my headphones under "Play to"
    And I unplug them for 10 seconds and plug them in again
    Then the sound moves to my computer's own device within a couple of seconds, and back to the headphones
    When I play a site in the web player, and unplug them and plug them in again
    Then its sound moves and comes back in the same way
    When I play my own music and close every window of ShowSteward
    Then I still hear the music in OBS and in my headphones, without a break
    When I press Play and Pause on my keyboard
    Then Windows shows no second player for ShowSteward

  @by-hand @music/starts-once-on-a-real-stream @36a/short-loss-while-live @music/song-in-real-chat @to-build
  Scenario: The music on a real stream
    Given I chose a playlist to start with my stream
    When I start a real stream to Twitch from OBS
    Then the playlist starts playing in OBS, and doesn't start again when Twitch says I am live a moment later
    When I type "!song" in my own chat
    Then the reply in chat names the track and the artist
    When I switch OBS's WebSocket server off and on again within a few seconds
    Then the music never stops

  @by-hand @36a/usb-music-pulled-out @to-build
  Scenario: Pulling out a real USB drive
    Given music is playing from a real USB drive
    When I pull the drive out and plug it in again a minute later
    Then the player said why it stopped
    And the music carries on

  @by-hand @music/real-site-plays @music/real-app-followed @to-build
  Scenario: A real music site and a real music app
    Given I am signed in to a real music site in the web player, and OBS is open
    And music is playing
    When I play something on the site
    Then I hear it, and the meter of "ShowSteward Music" moves in OBS
    And ShowSteward's own music has stopped
    When I play a song in a music app of my own, and add that app on the Sources page
    Then "Right now" names the song and the artist

  @by-hand @music/plex-approved-for-real @36/plex-library-gone @music/real-plex-server-stopped @music/plex-device-list @to-build
  Scenario: An hour with my real Plex account and server
    Given I have a Plex account and pressed "Connect Plex"
    When I approve ShowSteward on Plex's page
    Then any code Plex showed was the same as ShowSteward's, and ShowSteward lists my server
    When I stop sharing a library that I use, on the server
    Then the Plex libraries page says that the server no longer lists it, and it keeps its label
    When I share it again a few minutes later
    Then it comes back by itself within about a minute, with its favourites
    When I stop my Plex server for a few minutes, and start it again
    Then Activity said within a minute that it went offline, once, with "Fix"
    And the Plex libraries page said that it was offline until I started it again
    When I sign out of Plex, and open Authorized Devices on plex.tv
    Then ShowSteward is still listed there, and I can remove it

  @by-hand @78a/plex-renews-itself @to-build
  Scenario: More than three days with a real Plex account
    Given I signed in to Plex and have closed and opened ShowSteward since
    When I play Plex music more than 3 days later
    Then it plays without my signing in again
    And plex.tv lists ShowSteward once under Authorized Devices
