Feature: Music in the main window's bar

  @screen @1b/music-icon-and-panel
  Scenario Outline: The Music icon while the music is <doing>
    Given my music is "Night Drive" by "Paper Lanterns", <doing>
    When I open the dashboard
    Then the "Music" icon shows "<picture>"
    And the "Music" icon says "<name>"

    Examples:
      | doing                                           | picture                                          | name                                                                       |
      | "playing, half way through"                     | three moving bars, in a ring that is half full   | Music. Playing: Night Drive, Paper Lanterns                                |
      | "paused"                                        | a pause sign                                     | Music. Paused: Night Drive, Paper Lanterns                                 |
      | "playing, with Send music to stream off"        | three moving bars, with headphones in the corner | Music. Playing: Night Drive, Paper Lanterns. Only you hear it              |
      | "playing, with ShowSteward Music gone from OBS" | three moving bars, with a warning sign           | Music. Playing: Night Drive, Paper Lanterns. It isn't reaching your stream |
      | "in my library, and not playing"                | the plain Music icon                             | Music                                                                      |
      | "playing, from a web radio with no length"      | three moving bars, in an empty ring              | Music. Playing: Night Drive, Paper Lanterns                                |

  @screen @shell/music-icons-panel
  Scenario: The Music panel, from its volumes to the library
    Given my music is "Night Drive" by "Paper Lanterns", "playing, half way through"
    And 120 songs are up next
    And the Music panel is on my dashboard
    When I press the "Music" icon
    Then the Music panel has:
      | what                     |
      | the cover of Night Drive |
      | Night Drive              |
      | 3:20                     |
      | Shuffle                  |
      | Previous                 |
      | Pause                    |
      | Next                     |
      | Repeat                   |
      | Stream volume            |
      | You volume               |
      | Send music to stream     |
      | Up next                  |
      | Playlists                |
      | Search                   |
      | Open library             |
    And the list "Up next" has 50 rows
    And the page says "And 70 more songs, in the library."
    When I ask Windows for less motion
    Then the "Music" icon shows "three still bars, in a ring that is half full"
    When I turn off "Send music to stream"
    Then I can't change "Stream volume" on the "Music" icon's panel
    And I can change "You volume" on the "Music" icon's panel
    When I press "Pause" on the "Music" icon's panel
    Then both Music panels say "Play"
    When I press "Open library"
    Then the Music page opens

  @screen @shell/play-from-each-tab
  Scenario: Playing something from each tab of the Music panel
    Given I have a playlist "Late night" with 2 songs
    And I have the song "Night Drive"
    And "Night Drive" is a favourite
    And up next are:
      | song      |
      | Tidewater |
      | Lanterns  |
      | Slow Boat |
    When I press the "Music" icon
    And I press "Play Slow Boat"
    Then ShowSteward is asked to "Play", with:
      | what | is        |
      | song | Slow Boat |
    When I choose "Playlists"
    And I press "Play Late night"
    Then ShowSteward is asked to "Play", with:
      | what     | is         |
      | playlist | Late night |
    When I press "Play Favourites"
    Then ShowSteward is asked to "Play", with:
      | what     | is         |
      | playlist | Favourites |

  @screen @shell/search-in-the-music-panel
  Scenario: Finding a song in the Music panel, and playing it
    Given I have the song "Night Drive"
    When I press the "Music" icon
    And I choose "Search"
    Then the page says "Type part of a song, an artist or an album."
    When I type "zzz" in "Search your music"
    Then the page says 'Nothing in your music matches "zzz".'
    When I type "night" in "Search your music"
    And I press "Play Night Drive"
    Then ShowSteward is asked to "Play", with:
      | what | is          |
      | song | Night Drive |

  @screen @shell/no-music-in-the-bar
  Scenario: I have no music
    Given I have no music of my own
    And "Starter music" is off
    When I press the "Music" icon
    Then the Music panel says "No music yet"
    And I can press "Add music"
    When I open the compact strip
    Then the compact strip says "No music yet"
