Feature: Searching my music

  Background:
    Given "Starter music" is off

  @core @35/search-the-library
  Scenario: One search finds everything with that word
    Given I have these songs:
      | song       | artist    | album        | label          |
      | Low Tide   | Kato      | Dusk         | Play on stream |
      | High Tide  | Kato      | Dusk         | Do not stream  |
      | Amber      | Tidebreak | Dusk         | Play on stream |
      | Night Bus  | Kato      | Evening Tide | Play on stream |
      | Glasshouse | Kato      | Dusk         | Play on stream |
    And I have the playlist "Tide songs", with:
      | song  |
      | Amber |
    And "Only tracks that play on stream" is off
    When I search my music for "tide"
    Then I find:
      | what     | name         |
      | song     | High Tide    |
      | song     | Low Tide     |
      | song     | Night Bus    |
      | song     | Amber        |
      | artist   | Tidebreak    |
      | album    | Evening Tide |
      | playlist | Tide songs   |

  @core @35/stream-filter-tick @music/search-forgives-spelling
  Scenario Outline: Searching for "<words>", with "Only tracks that play on stream" <switch>
    Given I have these songs:
      | song        | artist    | label          |
      | Café Lights | Nora Vale | Play on stream |
      | Low Tide    | Kato      | Play on stream |
      | High Tide   | Kato      | Do not stream  |
    And "Only tracks that play on stream" is <switch>
    When I search my music for "<words>"
    Then I find:
      | what | name    |
      | song | <found> |

    Examples:
      | words      | switch | found       |
      | CAFÉ       | off    | Café Lights |
      | cafe       | off    | Café Lights |
      | lights caf | off    | Café Lights |
      | nora café  | off    | Café Lights |
      | tide       | on     | Low Tide    |

  @screen @music/many-tracks-found
  Scenario: Typing in the search box of the Library
    Given I have 20 songs with "tide" in their names, one of them "Low Tide", and all on the album "Evening Tide"
    And I am on the Folders page
    When I type "tide" in "Search your music"
    Then the Songs page opens
    And the list "Tracks found" has 8 rows
    And "Evening Tide" is under them
    And "Tide" is in bold in "Low Tide"
    And I can press "Show 12 more"
    When I type "zzz" in "Search your music"
    Then the page says 'Nothing found for "zzz"'
    And the page says "Check the spelling, or try fewer words."
    When I type "" in "Search your music"
    Then every song is in the list again

  @screen @music/wider-search-offered
  Scenario: A filter hides what I am looking for
    Given I have these songs:
      | song      | label          |
      | High Tide | Do not stream  |
      | Amber     | Play on stream |
    And I am on the Plex page
    When I type "tide" in "Search your music"
    Then the Songs page opens
    And "High Tide" is in the list
    And "Only tracks that play on stream" is off
    When I turn on "Only tracks that play on stream"
    Then "Only tracks that play on stream" is on
    And the page says "It may be in music these filters leave out."
    When I press "Search all of it"
    Then "Only tracks that play on stream" is off
    And "Search your music" has the words "tide"
    And "High Tide" is in the list

  @screen @music/late-answer-ignored
  Scenario: A slow answer never replaces a newer one
    Given I have these songs:
      | song     |
      | Low Tide |
      | Timber   |
    And I am on the Songs page
    And the answer for "ti" comes after the one for "tide"
    When I type "ti" in "Search your music"
    And I type "tide" in "Search your music"
    Then the list has:
      | Title    |
      | Low Tide |

  @by-hand @35a/search-as-you-type @to-build
  Scenario: The search keeps up with my typing
    Given my own library, with thousands of songs
    When I type a song's name in the search box
    Then the results follow each letter without a wait
