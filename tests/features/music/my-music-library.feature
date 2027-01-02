Feature: My music library

  Background:
    Given "Starter music" is off

  @screen @35/fresh-library-is-empty
  Scenario: The music pages before I add any music
    Given I have no music of my own
    When I open the Music page
    Then the page has the tabs:
      | tab        |
      | Library    |
      | Playlists  |
      | Queue      |
      | Web player |
      | Settings   |
    And "Library" is chosen
    And I can press:
      | button       |
      | Add a folder |
      | Connect Plex |
    And these pages say:
      | page          | title                | what to do                                                                        |
      | Songs         | No music yet         |                                                                                   |
      | Artists       | No artists yet       | Add a folder of music or connect Plex, and they show here.                        |
      | Albums        | No albums yet        | Add a folder of music or connect Plex, and they show here.                        |
      | Folders       | No folders yet       | MP3, FLAC, WAV, Ogg, Opus and M4A files. New files are picked up as you add them. |
      | Plex          | Plex isn't connected |                                                                                   |
      | Favourites    | No favourites yet    | Open the "…" menu of any track and choose "Add to favourites".                    |
      | Queue         | Nothing is up next   | Play an album or a playlist, or choose Add to queue in a track's menu.            |
      | Missing files | Nothing is missing   |                                                                                   |
    When I open the Queue page
    Then I can't press "Save as playlist"

  @screen @music/library-says-how-many
  Scenario: What the library says about my music
    Given I have this music:
      | songs | from         | label          |
      | 255   | Stream music | Play on stream |
      | 3     | Quiet        | Do not stream  |
      | 6     | Plex         | Play on stream |
    When I open the Songs page
    Then the page says:
      | words                                                     |
      | 258 on this computer · 6 on Plex · 3 not played on stream |
      | Nothing playing                                           |
      | Choose something to play                                  |
    And I can't press "Play"
    And I can't press "Next"
    And I can't press "Previous"
    When I play "Tidewater"
    And 1 minute passes
    And I press "Pause"
    Then "Tidewater" is under "Played lately"
    When I press "Play Tidewater"
    Then viewers can hear "Tidewater"
    When I open the Plex page
    Then the list has 6 rows
    When I press "Manage sources"
    Then the Sources page opens
    And I can press "Add a folder"

  @screen @35/long-list-keeps-place
  Scenario: A long list stays where I was looking
    Given I have 300 albums
    And I am on the Albums page
    When I scroll down to "Album 150"
    And I add the album "Evening"
    Then the page counts 301 albums
    And "Album 150" is in view
    When I go to another page and come back
    Then "Album 150" is in view

  @screen @35/small-and-portrait-pages @music/pages-on-portrait-screen
  Scenario: Every page of my library fits a small Studio and a portrait one
    Given music is playing
    And "The very long night we built the whole harbour out of driftwood" is excluded
    And I have a playlist "Everything we danced to on the longest night of the whole summer" with 3 songs
    And I have the album "Everything we heard from the harbour wall", with:
      | song    |
      | Low Sun |
    When I open the Music page
    Then these pages fit in every size of window:
      | page                                                                            |
      | Songs                                                                           |
      | Artists                                                                         |
      | Albums                                                                          |
      | the album "Everything we heard from the harbour wall"                           |
      | Folders                                                                         |
      | Plex                                                                            |
      | Favourites                                                                      |
      | Playlists                                                                       |
      | the playlist "Everything we danced to on the longest night of the whole summer" |

  @screen @music/small-and-portrait-settings
  Scenario: The queue, the web player and every page of Music's settings fit a small Studio and a portrait one
    Given music is playing
    And "The very long night we built the whole harbour out of driftwood" is excluded
    When I open the Music page
    Then these pages fit in every size of window:
      | page           |
      | Queue          |
      | Excluded       |
      | Missing files  |
      | Web player     |
      | Sources        |
      | Connect Plex   |
      | Plex libraries |
      | Playing        |
      | Audio routing  |

  @screen @music/menu-and-player-stay-in-reach
  Scenario: The menu and the player stay in reach in a small Studio and a portrait one
    Given music is playing
    When I open the Music page
    And the Studio is as small as it goes
    Then "Menu" is beside "Library"
    And I can press "Pause"
    And I can press "Next"
    When the Studio is on a portrait monitor
    Then "Menu" is beside "Library"
    And I can press "Pause"
    And I can press "Next"
