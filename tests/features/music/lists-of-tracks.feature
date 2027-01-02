Feature: Lists of tracks

  @screen @35/one-line-tracks
  Scenario Outline: The same row, headings and buttons in <list>
    Given I have these songs:
      | song     | artist    | album   | folder       | also in                                    |
      | Low Tide | Nora Vale | Evening | Stream music | Cosy building, my favourites and the queue |
      | Amber    | Kato      | Evening | Stream music |                                            |
      | Dawn     | Nora Vale | Harbour | Stream music | my excluded songs                          |
    And the Studio is 2560 by 1440
    When <I open it>
    Then each song is on one line, under the headings "<headings>"
    And I <source> see where each song is from
    And I <can> press "Title"
    When I tick the songs 1 to 1
    Then the page says "1 ticked"
    And the buttons for what I ticked are "<buttons>"

    Examples:
      | list                | I open it                           | headings                             | source | can   | buttons                                                                       |
      | what a search found | I search my music for "tide"        | Title, Artist, Album, Label, Time    | can    | can   | Play, Play next, Add to queue, Add to playlist, Exclude                       |
      | a playlist          | I open the playlist "Cosy building" | #, Title, Artist, Album, Label, Time | can    | can't | Play, Play next, Add to queue, Add to playlist, Exclude, Remove from playlist |
      | Favourites          | I open the Favourites page          | Title, Artist, Album, Label, Time    | can    | can't | Play, Play next, Add to queue, Add to playlist, Exclude                       |
      | the Excluded page   | I open the Excluded page            | Title, Artist, Album, Excluded, Time | can    | can't | Play, Play next, Add to queue, Add to playlist, Put back                      |
      | the queue           | I open the Queue page               | #, Title, Artist, Album, Label, Time | can    | can't | Play, Play next, Add to queue, Add to playlist, Exclude, Remove from queue    |
      | a folder            | I open the folder "Stream music"    | File, Title, Artist, Label, Time     | can't  | can   | Play, Play next, Add to queue, Add to playlist, Exclude                       |
      | an artist's page    | I open the artist "Nora Vale"       | Title, Album, Label, Time            | can    | can   | Play, Play next, Add to queue, Add to playlist, Exclude                       |
      | an album of several | I open the album "Evening"          | #, Title, Artist, Label, Time        | can't  | can   | Play, Play next, Add to queue, Add to playlist, Exclude                       |

  @screen @music/heading-sorts-list
  Scenario: Sorting an album, and playing from it with the keyboard
    Given I have the album "Evening", with:
      | song      | label          |
      | Low Tide  | Play on stream |
      | Amber     | Play on stream |
      | Tidewater | Do not stream  |
    When I open the album "Evening"
    Then "Tidewater" says "Do not stream"
    And "Tidewater" is dimmed
    And "Low Tide" has no "Play on stream"
    When I press "Title"
    Then the list has:
      | Title     |
      | Amber     |
      | Low Tide  |
      | Tidewater |
    When I press "Title"
    Then the list has:
      | Title     |
      | Tidewater |
      | Low Tide  |
      | Amber     |
    When I press "Title"
    Then the list has:
      | Title     |
      | Low Tide  |
      | Amber     |
      | Tidewater |
    When I go to "Amber" with the keyboard
    And I press the key "Enter"
    Then viewers can hear "Amber"

  @screen @music/ticks-rows-between
  Scenario: Ticking several tracks at once, and one Undo for all of them
    Given I have the album "Evening", with:
      | song      |
      | Low Tide  |
      | Amber     |
      | High Tide |
      | Tidewater |
      | Low Sun   |
      | Night Bus |
    And I have the album "Evening" open
    When I point at "Amber"
    Then only "Amber" shows a tick box
    When I tick the songs 2 to 5
    Then these are ticked:
      | song      |
      | Amber     |
      | High Tide |
      | Tidewater |
      | Low Sun   |
    And the page says "4 ticked"
    When I press "Exclude"
    Then these say:
      | what      | says        |
      | Amber     | passed over |
      | High Tide | passed over |
      | Tidewater | passed over |
      | Low Sun   | passed over |
    When I press "Undo"
    Then I am told "4 tracks can play again"
    And the page doesn't say "passed over"
    When I press "Play next" for what I ticked
    And I press "Untick all"
    Then I am told "4 tracks play next"
    And up next are:
      | song      |
      | Amber     |
      | High Tide |
      | Tidewater |
      | Low Sun   |
    And the page doesn't say "4 ticked"

  @screen @35/whole-name-on-hover
  Scenario: A name that is too long to fit
    Given the Studio is as small as it goes
    And I have these songs:
      | song                                                      | artist                                              | album                                              |
      | The song we wrote in the back of the van on the way home  | Nora Vale and the Harbour Wall Philharmonic Players | Everything we heard on the longest night of summer |
      | The other song we wrote in the back of the van on the way | Kato                                                | Dusk                                               |
    And "The song we wrote in the back of the van on the way home" is playing
    When I open the Songs page
    And I point at "The other song we wrote in the back of the van on the way"
    Then I see the whole of "The other song we wrote in the back of the van on the way"
    When I open the Queue page
    And I point at "The song we wrote in the back of the van on the way home" in the player
    Then I see the whole of "The song we wrote in the back of the van on the way home"
    When I open the Albums page
    And I point at "Everything we heard on the longest night of summer"
    Then I see the whole of "Everything we heard on the longest night of summer"
    When I open the Artists page
    And I point at "Nora Vale and the Harbour Wall Philharmonic Players"
    Then I see the whole of "Nora Vale and the Harbour Wall Philharmonic Players"

  @screen @35/thousands-of-tracks @35/compact-density
  Scenario: A playlist as long as one can be, from end to end and in fewer pixels
    Given I have a playlist "Everything" with 1000 songs
    And I have the playlist "Everything" open
    When I go to "Everything 10" with the keyboard
    And I press the key "Home"
    Then "Everything 1" is in view
    And the keyboard is on "Everything 1"
    When I press the key "End"
    Then "Everything 1000" is in view
    And the keyboard is on "Everything 1000"
    And each row is 36 pixels tall
    When I open the Appearance page
    And I choose "Compact" for "Density"
    And I open the playlist "Everything"
    And I scroll down to "Everything 100"
    Then each row is 28 pixels tall
    And there is no gap between the rows

  @by-hand @music/long-list-feels-smooth @to-build
  Scenario: Scrolling my own library
    Given my own library, with thousands of songs
    When I scroll through a long list with the mouse wheel, as fast as I like
    Then it feels smooth, with no empty rows left on the screen

  @screen @35/screen-reader-pages
  Scenario Outline: A screen reader says what each button does, and for which song, in <list>
    Given I have these songs:
      | song     | artist    | album   | folder       | also in       |
      | Low Tide | Nora Vale | Evening | Stream music | Cosy building |
      | Amber    | Kato      | Evening | Stream music | Cosy building |
    And viewers can hear "Low Tide"
    When <I open it>
    Then a screen reader can name everything on the page
    And a screen reader reads these buttons:
      | button            |
      | <its own>         |
      | Play Low Tide     |
      | More for Low Tide |
      | Play Amber        |
      | More for Amber    |
      | Shuffle           |
      | Previous          |
      | Pause             |
      | Next              |
      | Repeat: off       |
      | Exclude           |

    Examples:
      | list       | I open it                           | its own                            |
      | an album   | I open the album "Evening"          | Title, not sorted. Sort by title   |
      | a playlist | I open the playlist "Cosy building" | Move Low Tide: Alt with Up or Down |
