Feature: Albums and artists

  Background:
    Given "Starter music" is off

  @screen @35/album-cover-size
  Scenario: An album, as a cover, as a row and on its own page
    Given I have these songs:
      | song      | artist    | album                                                          | from         | label         |
      | Tidewater | Nora Vale | Everything we heard from the harbour wall on the longest night | Stream music | Do not stream |
      | Low Sun   | Nora Vale | Everything we heard from the harbour wall on the longest night | Stream music | Do not stream |
    And the Studio is 1920 by 1080
    When I open the Albums page
    Then each cover is about 140 pixels wide
    And under it are the album's name, on 2 lines at most, its artist and its source
    When I choose "List"
    Then the list has:
      | Album                                                          | Artist    | Tracks   | Source |
      | Everything we heard from the harbour wall on the longest night | Nora Vale | 2 tracks | Local  |
    When I open the album "Everything we heard from the harbour wall on the longest night"
    Then the page says "Do not stream"
    And "Tidewater" says "skipped while you're live"
    And "Low Sun" says "skipped while you're live"
    When I remove the folder "Stream music" from ShowSteward
    Then the page says "This album isn't here any more"

  @screen @music/albums-follow-search
  Scenario: Finding an album or an artist by typing
    Given I have these songs:
      | song      | artist    | album        | from         |
      | Tidewater | Nora Vale | Evening Tide | Stream music |
      | Low Sun   | Nora Vale | Low Tide     | Stream music |
      | Night Bus | Kato      | Glasshouse   | Plex         |
    When I open the Albums page
    And I choose "Plex" for "Source"
    Then the list has:
      | Album      |
      | Glasshouse |
    When I choose "All sources" for "Source"
    And I type "tide" in "Search your albums"
    Then the list has:
      | Album        |
      | Evening Tide |
      | Low Tide     |
    And the page says "2 albums found"
    When I type "zzz" in "Search your albums"
    Then the page says 'No albums found for "zzz"'
    And the page says "Check the spelling, or try fewer words."
    When I open the Artists page
    And I type "nora" in "Search your artists"
    Then the list has:
      | Artist    |
      | Nora Vale |
    When I open the artist "Nora Vale"
    And I press "Back"
    Then "Search your artists" has the words "nora"
    And the list has:
      | Artist    |
      | Nora Vale |

  @core @35/artists-from-both-sources
  Scenario: My folders and my Plex server in one library
    Given I have these songs:
      | song       | artist    | album   | from                      |
      | Tidewater  | Nora Vale | Evening | the folder "Stream music" |
      | Amber      | Kato      | Dusk    | the folder "Stream music" |
      | Glasshouse | Nora Vale | Harbour | my Plex server "Attic"    |
    And I have the playlist "Evenings" on Plex
    And "Glasshouse" is playing
    When I press "Exclude"
    Then "Glasshouse" is excluded
    And nothing is sent to Plex
    When I add "Amber" to the playlist "Evenings" on Plex
    Then I am told "A playlist on your Plex server can only hold music from Plex."
    And the playlist "Evenings" is as I left it
    When my Plex server "Attic" goes offline
    Then my songs are:
      | song       |
      | Amber      |
      | Glasshouse |
      | Tidewater  |
    And my artists are:
      | artist    | albums           | songs                 |
      | Kato      | Dusk             | Amber                 |
      | Nora Vale | Evening, Harbour | Tidewater, Glasshouse |
    When I search my music for "glass"
    Then I find:
      | what | name       |
      | song | Glasshouse |
    And I am told "Your Plex server is offline, so its music is shown from the last sync."

  @core @35a/album-cover @35a/changed-cover-read-again
  Scenario: Where a cover comes from, and what a new one changes
    Given I have these songs:
      | song      | album   | picture in its file | picture beside it |
      | Tidewater | Evening | yes                 |                   |
      | Low Tide  | Harbour |                     | cover.jpg         |
      | Night Bus | Lofi    |                     | folder.jpg        |
      | Amber     | Dusk    | yes                 | cover.jpg         |
      | Low Sun   | Dusk    |                     | cover.jpg         |
    When I press "Scan now"
    Then my albums are:
      | album   | cover                    |
      | Dusk    | the one in its songs     |
      | Evening | the one in its songs     |
      | Harbour | the one beside its songs |
      | Lofi    | the one beside its songs |
    When I put another picture in place of every "cover.jpg"
    And I press "Scan now"
    Then these songs have the new picture:
      | song     |
      | Low Tide |
      | Low Sun  |
    And the album "Harbour" has the new picture
    And "Amber" keeps its own picture
