Feature: The Music settings

  @screen @36/music-settings-kept @music/hear-it-with-test-alert @music/song-reply-in-settings @music/label-has-no-switch @9t/song-command-page
  Scenario: Changing the Music settings, kept without a Save button
    Given my overlay is open in OBS
    And music is playing
    And "Loudness levelling" is on
    And I am on the Playing page
    When I press "Hear it with a test alert"
    Then I am told "Playing a test alert over the music"
    And these have no switch:
      | what                                                          |
      | Tracks labelled "Do not stream" are skipped while you're live |
    When I set "Crossfade" to "4 s"
    And I turn off "Loudness levelling"
    And I set "Lower it by" to "30%"
    And I turn off "Lower music during alerts"
    And I go to another page and come back
    Then my settings are:
      | setting                   | is  |
      | Crossfade                 | 4 s |
      | Loudness levelling        | off |
      | Lower it by               | 30% |
      | Lower music during alerts | off |
    When I type "{title} by {artist}" in "Reply"
    Then the page says 'Preview: "Paperweight Waltz by Hold Music Heroes"'
    When I open the command "!song"
    And I type "On now: {title}" in "Reply"
    Then the preview shows "On now: Hollow Log"

  @screen @music/slider-ends-where-i-let-go
  Scenario: A setting when saving is slow
    Given "Lower it by" is set to "60%"
    And saving is slow
    And I am on the Playing page
    When I drag "Lower it by" through every step to "90%"
    And I go to another page and come back
    Then "Lower it by" is set to "90%"

  @screen @music/setting-not-saved
  Scenario: A setting that can't be saved
    Given "Loudness levelling" is on
    And I am on the Playing page
    When ShowSteward can't write its settings
    And I turn off "Loudness levelling"
    Then I am told "Not saved"
    And I am told "ShowSteward could not write its settings. Is the disk full?"
    And "Loudness levelling" is on

  @screen @36/queues-link-to-settings
  Scenario: Taking turns says how lowering the music is set
    Given my settings are:
      | setting                   | is  |
      | Lower music during alerts | on  |
      | Lower it by               | 60% |
    When I open the Taking turns page
    Then "Lower music during alerts" says "On: it goes down by 60%, then comes back up by itself."
    And "Lower music during alerts" has no switch
    When I press "Music settings"
    And I turn off "Lower music during alerts"
    And I open the Taking turns page
    Then "Lower music during alerts" says "Off: the music stays as loud as it was."

  @core @music/settings-after-restart @music/volumes-kept @music/song-reply-kept @music/label-and-note-kept @music/kept-after-restart
  Scenario: My music and its settings are as I left them after a restart
    Given my settings are:
      | setting     | is  |
      | Stream      | 45  |
      | Listen      | 70  |
      | Crossfade   | 4 s |
      | Lower it by | 30% |
    And I changed the command "!song" to have:
      | what  | is              |
      | Reply | On now: {title} |
    And I have a playlist "Cosy building" with 3 songs
    And the folder "Old mixtapes" is labelled "Do not stream", with the note "Bought on Bandcamp"
    And "First Light" is at 1:20
    And the music is paused
    And up next are:
      | song        |
      | Second Wind |
      | Amber       |
      | Low Sun     |
    When ShowSteward restarts
    Then my settings are:
      | setting     | is  |
      | Stream      | 45  |
      | Listen      | 70  |
      | Crossfade   | 4 s |
      | Lower it by | 30% |
    And my playlists are:
      | name          | songs |
      | Cosy building | 3     |
    And the folder "Old mixtapes" is labelled "Do not stream", with the note "Bought on Bandcamp"
    And viewers hear nothing
    And up next are:
      | song        |
      | Second Wind |
      | Amber       |
      | Low Sun     |
    When I press "Play"
    Then viewers can hear "First Light"
    And "First Light" is at 1:20
    When Kettle_Kat says "!song" in chat
    Then ShowSteward says "On now: First Light" in chat
