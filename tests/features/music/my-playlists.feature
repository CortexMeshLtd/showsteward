Feature: My playlists

  @core @music/make-a-playlist
  Scenario: A playlist of my own, and a copy that goes its own way
    Given "Glasshouse" is playing
    And I have no playlists
    When I make the playlist "Cosy building"
    And I play the playlist "Cosy building"
    Then I am told "That playlist has no playable tracks yet."
    And "Glasshouse" is playing
    When I add "Amber" to the playlist "Cosy building"
    And I add "Low Tide" to the playlist "Cosy building"
    Then the playlist "Cosy building" has:
      | song     |
      | Amber    |
      | Low Tide |
    When I add "Low Tide" to the playlist "Cosy building"
    Then the playlist "Cosy building" has:
      | song     |
      | Amber    |
      | Low Tide |
    When I choose "Duplicate" in the menu of "Cosy building"
    And I add "Tidewater" to the playlist "Cosy building (copy)"
    Then the playlist "Cosy building (copy)" has:
      | song      |
      | Amber     |
      | Low Tide  |
      | Tidewater |
    And the playlist "Cosy building" has:
      | song     |
      | Amber    |
      | Low Tide |

  @core @35/playlists-made-and-changed
  Scenario: A playlist that starts with my stream keeps doing it, renamed or brought back
    Given I have these playlists:
      | name          | songs     | starts with my stream | on my deck |
      | Amber nights  | Low Sun   |                       |            |
      | Cosy building | Tidewater | yes                   | yes        |
      | Dawn          | Amber     |                       |            |
    When I rename the playlist "Cosy building" to "Building"
    Then my playlists are:
      | name         |
      | Amber nights |
      | Building     |
      | Dawn         |
    When I delete the playlist "Building"
    Then there is no playlist "Building"
    When I press "Undo"
    Then my playlists are:
      | name         | songs     |
      | Amber nights | Low Sun   |
      | Building     | Tidewater |
      | Dawn         | Amber     |
    When my stream starts
    Then viewers can hear "Tidewater"
    When I play "Amber"
    And I press "Building" on "my deck"
    Then viewers can hear "Tidewater"

  @core @music/playlist-changed-elsewhere
  Scenario: A list that is out of date never takes out the wrong song
    Given I have the playlist "Cosy building", with:
      | song      |
      | Amber     |
      | Low Sun   |
      | Tidewater |
    When I take "Amber" out of the playlist "Cosy building"
    And I take "Low Sun" out of it in a window that still shows "Amber"
    Then I am told "That playlist has changed since you opened it. Try again."
    And the playlist "Cosy building" has:
      | song      |
      | Low Sun   |
      | Tidewater |

  @screen @music/menu-stays-with-its-track
  Scenario: A track's menu is open when the list changes under it
    Given I have the playlist "Cosy building", with:
      | song      |
      | Amber     |
      | Low Sun   |
      | Tidewater |
    And I have the playlist "Cosy building" open
    When I open the menu of "Low Sun"
    And "Amber" is taken out of the playlist "Cosy building" in another window
    And I choose "Remove from this playlist"
    Then the playlist "Cosy building" has:
      | song      |
      | Tidewater |

  @core @music/favourites-on-and-off
  Scenario: A favourite, until I say it isn't
    When I choose "Add to favourites" in the menu of "Low Tide"
    Then "Low Tide" is a favourite
    When I choose "Remove from favourites" in the menu of "Low Tide"
    Then "Low Tide" isn't a favourite

  @screen @music/starts-with-stream-switch
  Scenario: Making, copying and starting a playlist on its page
    Given I have a playlist "Cosy building" with 3 songs
    When I open the Playlists page
    And I press "New playlist"
    And I press "Create playlist"
    Then the page says "Give it a name."
    When I type "Amber nights" in "Name"
    And I press "Create playlist"
    And I open the Playlists page
    Then the list has:
      | Playlist      | Songs |
      | Favourites    | 0     |
      | Cosy building | 3     |
      | Amber nights  | 0     |
    When I open the playlist "Cosy building"
    And I choose "Duplicate" in the menu of "Cosy building"
    And I open the Playlists page
    Then the list has:
      | Playlist             | Songs |
      | Favourites           | 0     |
      | Cosy building        | 3     |
      | Amber nights         | 0     |
      | Cosy building (copy) | 3     |
    When I open the playlist "Cosy building"
    And I turn on "Use when stream starts"
    Then the page says "This playlist begins by itself when you go live."
    When I open the Playlists page
    Then "Cosy building" says "Starts with stream"

  @screen @music/playlist-from-a-song
  Scenario: Playing a playlist from a song in the middle
    Given I have the playlist "Cosy building", with:
      | song      |
      | Amber     |
      | Low Sun   |
      | Tidewater |
    And "Shuffle" is off
    And I have the playlist "Cosy building" open
    When I press "Play Low Sun"
    Then viewers can hear "Low Sun"
    When I press "Next"
    Then viewers can hear "Tidewater"

  @screen @music/song-moved-in-playlist
  Scenario: Putting a playlist in order
    Given I have the playlist "Cosy building", with:
      | song      |
      | Amber     |
      | Low Sun   |
      | Tidewater |
    And I have the playlist "Cosy building" open
    When I move "Low Sun" above "Amber"
    Then the list has:
      | Title     |
      | Low Sun   |
      | Amber     |
      | Tidewater |
    When I go to "Low Sun" with the keyboard
    And I press the key "Alt + Down"
    Then the list has:
      | Title     |
      | Amber     |
      | Low Sun   |
      | Tidewater |
    When I press the key "Alt + Up"
    Then the list has:
      | Title     |
      | Low Sun   |
      | Amber     |
      | Tidewater |
    When I go to "Tidewater" with the keyboard
    And I press the key "Alt + Up, Alt + Up"
    Then the list has:
      | Title     |
      | Tidewater |
      | Low Sun   |
      | Amber     |
    And the keyboard is on "Tidewater"
    When I choose "Remove from this playlist" in the menu of "Low Sun"
    And I press "Undo"
    Then the list has:
      | Title     |
      | Tidewater |
      | Low Sun   |
      | Amber     |

  @screen @music/plex-playlist-delete-asks
  Scenario: What my playlists say about songs that can't play, and one that is on Plex
    Given I have the playlist "Cosy building", with:
      | song      | label          | file |
      | Amber     | Play on stream |      |
      | High Tide | Do not stream  |      |
      | Night Bus | Do not stream  |      |
      | Low Sun   | Play on stream | gone |
    And I have the playlist "Evenings" on Plex, with:
      | song       | from |
      | Glasshouse | Plex |
      | Tidewater  | Plex |
    When I open the Playlists page
    Then "Cosy building" says "2 skipped live"
    And "Cosy building" says "1 can't play now"
    When I open the playlist "Evenings"
    And I choose "Export as M3U" in the menu of "Evenings"
    Then I am told "Nothing to export"
    And no file is made
    When I choose "Delete playlist" in the menu of "Evenings"
    Then I am asked "Delete Evenings from Plex?"
    And the page says "This can't be undone."
