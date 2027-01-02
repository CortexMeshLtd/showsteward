Feature: The music that comes with ShowSteward

  @core @35b/fresh-copy-has-music
  Scenario: There is music before I add any
    Given I have just installed ShowSteward
    And I am live
    When I turn off "Shuffle"
    And I play the album "ShowSteward starter music"
    Then my library has 61 songs
    And the album "ShowSteward starter music" has all 61 songs in order, each with the name of who made it
    And "Starter music" is labelled "Play on stream"
    And viewers can hear "Busking In the SunLight"
    And "Busking In the SunLight" is the newest under "Played lately"
    When I press "Next"
    Then viewers can hear "Bus Stop"
    And what has played this stream is:
      | song                    |
      | Busking In the SunLight |
    When I turn on "Shuffle"
    And I play the album "ShowSteward starter music"
    Then each of its 61 songs is played or up next once, and not in the album's order

  @core @35b/switch-off-and-on @35b/off-after-restart
  Scenario: I switch the starter music off, and on again
    Given "Starter music" is on
    And the folder "Stream music" has 3 songs
    And I have the playlist "Cosy building", with:
      | song     |
      | Bus Stop |
    And "Bus Stop" is a favourite
    And "Seasons Change" is excluded
    When I turn off "Starter music"
    And I search my music for "bus stop"
    Then I find nothing
    And my library has 3 songs
    And there is no album "ShowSteward starter music"
    And no songs are missing
    And "Bus Stop" can't be played
    When ShowSteward restarts
    Then my library has 3 songs
    When I turn on "Starter music"
    Then my library has 64 songs
    And "Bus Stop" is a favourite
    And "Seasons Change" is excluded

  @screen @music/starter-music-card
  Scenario: The starter music on the Sources page
    Given "Starter music" is on
    When I open the Sources page
    Then the page says "61 lo-fi tracks · about 3 hours"
    And "Starter music" says "61 tracks · Play on stream"
    And "Starter music" has no "ShowSteward starter music: Play on stream. Change the label"
    And "Starter music" has no "Remove ShowSteward starter music"
    When I turn off "Starter music"
    Then "Starter music" says "Off"
    And the page says "61 lo-fi tracks · about 3 hours"

  @screen @35b/tracks-in-credits
  Scenario: Who made the starter music
    Given I am on the Licences and notices page
    When I open "Animation, sound and music credits"
    Then all 61 starter songs are listed, each with who made it and "CC0"

  @core @music/notices-list-starter-songs
  Scenario: The notices that come with ShowSteward name every starter song
    When I look in the notices that are installed with ShowSteward
    Then all 61 starter songs are listed, each with the page it came from

  @by-hand @35b/loudness-matches @35b/installed-copy-has-music @to-build
  Scenario: The starter music in the installed ShowSteward, by ear
    Given I installed ShowSteward with its installer, and "ShowSteward Music" is in my real OBS
    When I open the Sources page
    Then it says 61 tracks
    When I play a few starter songs and then one of my own, and listen to a recording of my stream
    Then the "ShowSteward Music" meter in OBS moves
    And they are about as loud as each other
    And none of them crackles, or is cut off at its start or end
