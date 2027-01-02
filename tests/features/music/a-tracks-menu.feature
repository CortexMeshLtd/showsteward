Feature: What I can do with a track

  @screen @35/track-menu
  Scenario: A track's menu, with the keyboard
    Given I have these songs:
      | song     | artist    | album   | from         |
      | Low Tide | Nora Vale | Evening | Stream music |
    And I have the album "Evening" open
    When I press "…" on "Low Tide"
    And I press the key "Down"
    Then I can choose these for "Low Tide":
      | choice               |
      | Play now             |
      | Play next            |
      | Add to queue         |
      | Add to playlist      |
      | Add to favourites    |
      | Exclude from playing |
      | Go to album          |
      | Go to artist         |
      | Show in its folder   |
    And the keyboard is on "Play next"
    When I press the key "Down, Down, Right"
    Then "New playlist…" is in the list
    When I press the key "Left"
    Then the keyboard is on "Add to playlist"
    When I press the key "Escape"
    Then the page has no "Play now"
    And the keyboard is on "Low Tide"
    When I press "…" on "Low Tide"
    And I press the key "Enter"
    Then viewers can hear "Low Tide"
    And the page has no "Play now"

  @screen @music/menu-goes-to-its-place
  Scenario: From a track to where it belongs
    Given I have these songs:
      | song       | artist     | album                     | from          |
      | Low Tide   | Nora Vale  | Evening                   | Stream music  |
      | Bus Stop   | HoliznaCC0 | ShowSteward starter music | Starter music |
      | Glasshouse | Kato       | Harbour                   | Plex          |
    And I have the playlist "Cosy building", with:
      | song       |
      | Low Tide   |
      | Bus Stop   |
      | Glasshouse |
    When I open the playlist "Cosy building"
    And I choose "Go to album" in the menu of "Low Tide"
    Then "Evening" opens
    When I open the playlist "Cosy building"
    And I choose "Go to artist" in the menu of "Low Tide"
    Then "Nora Vale" opens
    When I open the playlist "Cosy building"
    And I choose "Show in its folder" in the menu of "Low Tide"
    Then the Folders page opens
    And "Low Tide.mp3" is in the list
    When I open the playlist "Cosy building"
    And I press "…" on "Bus Stop"
    Then the page has no "Show in its folder"
    When I press the key "Escape"
    And I press "…" on "Glasshouse"
    Then the page has no "Show in its folder"

  @screen @35/add-to-playlist-menu
  Scenario: Adding a track to a playlist from its menu
    Given I have these playlists:
      | name          | music added |
      | Amber nights  | last month  |
      | Boss fights   | today       |
      | Cosy building | yesterday   |
      | Dawn          | last month  |
      | Evening       | 2 days ago  |
      | Late          | last month  |
      | Morning       | last month  |
      | Quiet hours   | last month  |
    And I have the song "Low Tide"
    And I am on the Songs page
    When I choose "Add to playlist" in the menu of "Low Tide"
    Then I can choose these for "Add to playlist":
      | choice        |
      | New playlist… |
      | Boss fights   |
      | Cosy building |
      | Evening       |
      | Amber nights  |
      | Dawn          |
      | Late          |
      | Morning       |
      | Quiet hours   |
    And the page has no "Find a playlist"
    When I choose "Boss fights"
    Then I am told "Added to Boss fights"
    When I choose "Add to playlist" in the menu of "Low Tide"
    And I choose "Boss fights"
    Then I am told "Nothing new for Boss fights"
    When I choose "Add to playlist" in the menu of "Low Tide"
    And I choose "New playlist…"
    And I type "Zen" in "Name"
    And I press "Create playlist"
    Then the playlist "Zen" has:
      | song     |
      | Low Tide |

  @screen @music/find-a-playlist
  Scenario: Finding a playlist when I have more than 8
    Given I have the song "Low Tide"
    And I have 8 playlists
    And I have the playlist "Boss fights and every other loud moment of last summer's marathon"
    And I am on the Songs page
    When I choose "Add to playlist" in the menu of "Low Tide"
    And I type "boss" in "Find a playlist"
    Then I can choose these for "Add to playlist":
      | choice                                                            |
      | New playlist…                                                     |
      | Boss fights and every other loud moment of last summer's marathon |
    When I point at "Boss fights and every other loud moment of last summer's marathon"
    Then I see the whole of "Boss fights and every other loud moment of last summer's marathon"
    And the menu is no wider than it was
    When I type "zzz" in "Find a playlist"
    Then the page says "No playlist has that in its name."
