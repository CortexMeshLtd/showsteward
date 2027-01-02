Feature: Music from another app, or a site

  @screen @36/another-app-added @music/other-app-where-sound-goes @music/other-app-taken-away
  Scenario: Following the apps I play music in
    Given ShowSteward follows "Spotify"
    And "foobar2000" plays "Tidewater" by "Northern Arcade"
    And the mixer is on
    And I am on the Sources page
    When I press "Add an app"
    And I choose "foobar2000"
    Then the list "What another app is playing" has:
      | app        |
      | Spotify    |
      | foobar2000 |
    And "Right now" says "Tidewater by Northern Arcade · foobar2000"
    And "Right now" says "The sound goes to Music in the mixer."
    When I turn off the mixer
    Then "Right now" says "The mixer is off, so only the song's name is shown. Switch it on to send the sound too."
    When the mixer can't run on this computer
    Then "Right now" says "Only the song's name is shown: the mixer, which sends the sound, doesn't run on this computer."
    When I press "Stop following foobar2000"
    Then the list "What another app is playing" has:
      | app     |
      | Spotify |
    And the page doesn't say "Tidewater"

  @core @music/other-app-right-now
  Scenario: What the app plays shows under "Right now"
    Given ShowSteward follows "Spotify"
    When "Spotify" plays "Tidewater" by "Northern Arcade"
    Then "Right now" says "Tidewater by Northern Arcade · Spotify"

  @core @36a/web-player-takes-over @36a/showsteward-takes-back @music/web-player-stops-with-stream
  Scenario: The web player and my own music take turns
    Given I am live
    And viewers can hear "First Light"
    When I play "Moss Radio" in the web player
    Then the music is paused
    And viewers can hear "Moss Radio"
    And I can hear "Moss Radio"
    When I play "First Light"
    Then viewers can hear "First Light"
    And viewers can't hear "Moss Radio"
    When I play "Moss Radio" in the web player
    And my stream ends
    Then viewers hear nothing
    And "Moss Radio" is paused

  @core @music/web-player-follows-volume
  Scenario: The volume controls work on a site too
    Given viewers can hear "Moss Radio" at 50
    And "Lower it by" is set to "60%"
    When I set "Stream" to "20"
    Then viewers can hear "Moss Radio" at 20
    When I hold down "Hold to lower music"
    Then viewers can hear "Moss Radio" at 8
    When I let go of "Hold to lower music"
    Then viewers can hear "Moss Radio" at 20
