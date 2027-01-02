Feature: Playing music and the queue

  @core @9t/play-without-music @music/start-with-nothing-to-play @music/tray-music-item @music/tray-without-music
  Scenario: Playing with no music at all
    Given I have no music of my own
    And "Starter music" is off
    And "Start playing when the stream starts" is on
    When I press "Play"
    Then I am told "Nothing to play yet. Add some music to the queue first."
    When my stream starts
    Then I am warned "The music could not start with your stream. Nothing to play yet. Add some music to the queue first."
    When ShowSteward's tray icon starts again
    Then the tray icon has:
      | what  | is   |
      | Music | none |
    When I add the song "First Light"
    And I play "First Light"
    And ShowSteward's tray icon starts again
    Then the tray icon has:
      | what  | is                   |
      | Music | playing: First Light |
    When I press "Pause"
    And ShowSteward's tray icon starts again
    Then the tray icon has:
      | what  | is                  |
      | Music | paused: First Light |

  @core @40/tray-pause-music
  Scenario: I pause my music from the tray icon, and play it again
    Given viewers can hear "First Light"
    When I press "Pause music" on "the tray icon"
    Then viewers hear nothing
    And the tray icon has:
      | what  | is                  |
      | Music | paused: First Light |
    When I press "Play music" on "the tray icon"
    Then viewers can hear "First Light"
    And the tray icon has:
      | what  | is                   |
      | Music | playing: First Light |

  @core @music/pause-while-loading @music/heard-by-both
  Scenario: Pausing a song before it is heard, and playing it
    Given my music is in every scene in OBS
    When I play "First Light"
    And I press "Pause" before it is heard
    Then the music is paused
    And "First Light" is at 0:00
    And viewers hear nothing
    When I press "Play"
    Then viewers and I hear "First Light" at the same place

  @core @36a/next-track-starts @music/previous-button @music/next-leaves-repeated-track
  Scenario: Next and Previous
    Given "Crossfade" is off
    And "Repeat" is set to "this track"
    And viewers can hear "First Light"
    And up next are:
      | song        |
      | Second Wind |
      | Amber       |
    When I press "Next"
    Then viewers can hear "Second Wind"
    And viewers can't hear "First Light"
    When 5 seconds pass
    And I press "Previous"
    Then viewers can hear "Second Wind"
    And "Second Wind" is at 0:00
    When 3 seconds pass
    And I press "Previous"
    Then viewers can hear "First Light"
    And up next are:
      | song        |
      | Second Wind |
      | Amber       |

  @core @music/repeat-choices
  Scenario Outline: What plays when the last track in the queue ends, with Repeat <repeat>
    Given "Repeat" is set to "<repeat>"
    And I have played "First Light"
    And "Second Wind" is playing with nothing after it
    When "Second Wind" ends
    Then <next> is playing

    Examples:
      | repeat     | next                         |
      | off        | another song from my library |
      | all        | "First Light"                |
      | this track | "Second Wind"                |

  @core @music/shuffle-plays-each-once @music/shuffle-off-restores-order
  Scenario: Shuffle plays everything once before any song comes again
    Given my settings are:
      | setting | is  |
      | Shuffle | on  |
      | Repeat  | all |
    And I have a playlist "Cosy building" with 10 songs
    When I play the playlist "Cosy building"
    And 20 songs have played
    Then each song has played 2 times
    When I turn off "Shuffle"
    Then what is left of the queue is in the order of "Cosy building"

  @core @music/shuffle-never-twice-in-a-row
  Scenario: With two songs on Shuffle, neither plays twice in a row
    Given my settings are:
      | setting | is  |
      | Shuffle | on  |
      | Repeat  | all |
    And I have a playlist "Two songs" with 2 songs
    When I play the playlist "Two songs"
    And 30 songs have played
    Then each song has played 15 times
    And no song played twice in a row

  @core @music/undo-keeps-who-asked
  Scenario: Undoing a removal keeps who asked for the track
    Given up next are:
      | song        | asked for by |
      | First Light |              |
      | Second Wind | Rookwood     |
      | Amber       |              |
    When I take "Second Wind" out of the queue
    Then up next are:
      | song        | asked for by |
      | First Light |              |
      | Amber       |              |
    When I press "Undo"
    Then up next are:
      | song        | asked for by |
      | First Light |              |
      | Second Wind | Rookwood     |
      | Amber       |              |

  @core @music/unplayable-track-skipped @music/failed-pick-keeps-playing
  Scenario: Tracks that won't play are skipped, and I am told why
    Given the file of the song "Broken" is damaged
    And OBS can't load the song "Stuck"
    And the file of the song "Gone" has been deleted
    And "First Light" is playing
    And up next are:
      | song        |
      | Broken      |
      | Stuck       |
      | Second Wind |
    When "First Light" ends
    Then viewers can hear "Second Wind"
    And what has played says that "Broken" was skipped, and why
    And what has played says that "Stuck" was skipped, and why
    When I play "Gone"
    Then I am told "Its file can't be found."
    And viewers can hear "Second Wind"

  @core @music/deck-says-nothing-played
  Scenario Outline: A deck never says the music plays when there was nothing it could play
    Given I am live
    And I have these songs:
      | song      | folder | label         |
      | Night Bus | Quiet  | Do not stream |
    When I press "<button>" on "<deck>"
    Then I am told "There was nothing to play"
    And viewers hear nothing

    Examples:
      | button     | deck    |
      | Play       | my deck |
      | Next track | my deck |

  @core @music/deck-key-refuses-next
  Scenario: A Stream Deck key shows that there was nothing to skip to
    Given I am live
    And I have these songs:
      | song      | folder | label         |
      | Night Bus | Quiet  | Do not stream |
    When I press "Next track" on my Stream Deck
    Then on my Stream Deck, "Next track" has "the warning triangle"

  @core @music/play-again-while-loading
  Scenario: Pressing Play again while a song is still loading doesn't stop it
    Given my Plex server "Attic" has the libraries:
      | library | songs            | label          |
      | Music   | Tidewater, Amber | Play on stream |
    And up next are:
      | song      |
      | Tidewater |
    When I press "Play" on my deck, and again before Plex has answered
    Then I am told "Music playing"
    And viewers can hear "Tidewater"

  @core @music/five-failures-stop
  Scenario: The music gives up once a whole playlist won't play
    Given I have a playlist "Cosy building" with 5 songs
    And the file of every song in it is damaged
    When I play the playlist "Cosy building"
    Then ShowSteward has tried each song in it 1 time
    And I am told "Several tracks in a row would not play, so the music has stopped. Check your music sources, then press play."
    When I press "Play"
    Then ShowSteward has tried each song in it 2 times
