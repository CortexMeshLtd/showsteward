Feature: What Your files has before I add any

  @screen @14/one-sound-at-a-time @14/own-waveforms @media/hear-one-stop-and-one-start
  Scenario: Only one plays at a time, and only I hear it
    Given I am live
    And the Studio is 1366 by 768
    And I am on the Your files page
    When I press "Sounds"
    Then every sound has a picture of its own sound, all equally wide
    And "Whoosh" and "Fanfare" have different pictures
    And the names have the rest of the row
    When I press "Play" on "Whoosh"
    Then only "Whoosh" is playing
    And viewers hear nothing
    When I press "Play" on "Fanfare"
    Then only "Fanfare" is playing
    When I press "Stop" on "Fanfare"
    Then "Fanfare" isn't playing
    When the Studio is as small as it goes
    Then no sound has a picture of its own sound
    And every sound still has its name and its play button

  @core @14/nineteen-sounds
  Scenario: 19 sounds come with ShowSteward
    Given I have just installed ShowSteward
    When I start ShowSteward
    Then these sounds come with it, and no others:
      | name          |
      | Soft chime    |
      | Curtain up    |
      | Ticket booth  |
      | Coin drop     |
      | Crowd arrives |
      | Applause      |
      | Whistle       |
      | Fanfare       |
      | Airhorn       |
      | Party pop     |
      | Whoosh        |
      | Ta-da         |
      | Crowd cheer   |
      | Whoopee       |
      | Boing         |
      | Slide whistle |
      | Rimshot       |
      | Clown horn    |
      | Sad trombone  |

  @screen @14/no-images-or-videos-yet @14/own-sounds-none @14/fonts-in-own-face
  Scenario: I have added nothing yet
    Given I have no files
    And I am on the Your files page
    When I press "Pictures"
    Then the page says "No pictures yet"
    And I can press "Add files"
    When I press "Videos"
    Then the page says "No videos yet"
    And I can press "Add files"
    When I press "Fonts"
    Then the list has 3 files
    And "Bungee" writes "mossy_owl just followed" in its own letters
    And "Nunito" writes "mossy_owl just followed" in its own letters
    And "Nunito Italic" writes "mossy_owl just followed" in its own letters
    When I press "Sounds"
    And I press "Mine only"
    Then the page says "No sounds match"
    When I press "Show all"
    Then the list has 19 files
