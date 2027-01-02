Feature: What each alert plays in a theme

  @screen @12/every-alert-in-theme @12/own-sound-says-so @12/change-one-animation
  Scenario: Look through Cosy's alerts, and pick another animation for one
    Given the follow alert has:
      | what  | is      |
      | Sound | Fanfare |
    And the cheer alert has:
      | what  | is            |
      | Sizes | 1,000 or more |
    And I have the theme "Cosy" open
    When I choose "Alerts"
    Then every alert is in the list, with its:
      | what      |
      | picture   |
      | animation |
      | length    |
    And "Cheer, 1,000 bits or more" is under "Cheer" in the list, and stays longer
    When I choose "Follow"
    Then the preview shows "Follow on a whole stream"
    And I can press "Play"
    And the page says "The alert's own: Fanfare. It is the same in every theme."
    When I choose "Raid"
    And I press "Change animation…"
    Then I can choose "Marquee" for "Folder"
    When I choose "Base animations" for "Folder"
    And I choose "Fireworks"
    Then I am told "Raid plays it from now on"
    And "Raid" says "Your pick"
    And the page says "From Base animations. Used only in this theme."

  @screen @real-overlay @looks/picks-in-my-own-card
  Scenario Outline: An animation I picked shows in the card of my own theme
    Given I have the animation "Curtain call", with:
      | what    | is               |
      | Copy of | Marquee · Follow |
    And I have the theme "Box office", with:
      | what                     | is            |
      | Alert card's fill colour | #f3e6cc       |
      | Alert card's opacity     | 100%          |
      | Alert card's border      | 6 px, #b3122b |
      | Follow's animation       | <animation>   |
    And in the theme "Box office", "Alert card" is drawn with "a card in the theme's own colours"
    And the theme "Box office" is on stream
    And I have the theme "Box office" open
    When I choose "Alerts"
    And I choose "Follow"
    Then my card is "#f3e6cc" with "#b3122b" edges in:
      | where            |
      | the preview      |
      | Follow's picture |

    Examples:
      | animation         |
      | Marquee · Big win |
      | Curtain call      |

  @screen @real-overlay @looks/no-card-in-my-colours
  Scenario: An animation with no card has my own theme's colours in the preview
    Given I have the theme "Box office", with:
      | what                | is            |
      | Alert card's border | 6 px, #b3122b |
      | Follow's animation  | Hype burst    |
    And I have the theme "Box office" open
    When I choose "Alerts"
    And I choose "Follow"
    Then the preview shows "the colour #b3122b"

  @core @12/pick-only-in-theme @12/themes-own-again
  Scenario: A pick stays in its own theme until I take it back
    Given the theme "Cosy" is on stream
    When I change the theme "Cosy" to have:
      | what             | is        |
      | Raid's animation | Fireworks |
    And OtherStreamer raids me with 42 viewers
    Then the alerts play with:
      | who           | alert | animation |
      | OtherStreamer | raid  | Fireworks |
    And there is no theme "My Cosy"
    When I put the theme "Marquee" on stream
    And OtherStreamer raids me with 42 viewers
    Then the alerts play with:
      | who           | alert | animation |
      | OtherStreamer | raid  | Marquee's |
    When I put the theme "Cosy" on stream
    And OtherStreamer raids me with 42 viewers
    Then the alerts play with:
      | who           | alert | animation |
      | OtherStreamer | raid  | Fireworks |
    When I press "Use Cosy's own"
    And OtherStreamer raids me with 42 viewers
    Then the alerts play with:
      | who           | alert | animation |
      | OtherStreamer | raid  | Cosy's    |
    And the theme "Cosy" has:
      | what             | is     |
      | Raid's animation | Cosy's |

  @screen @looks/own-animation-again
  Scenario: Take my pick back on the theme's page
    Given the theme "Cosy" has:
      | what             | is        |
      | Raid's animation | Fireworks |
    And I have the theme "Cosy" open
    When I choose "Alerts"
    And I choose "Raid"
    Then "Raid" says "Your pick"
    When I press "Use Cosy's own"
    Then "Raid" says "Cosy's own"
    And the keyboard is on "Change animation…"

  @core @12/size-has-its-own
  Scenario: A size plays something else, until the size or the animation is deleted
    Given the cheer alert has:
      | what  | is            |
      | Sizes | 1,000 or more |
    And I have the animation "Creeper pop"
    And the theme "Cosy" is on stream
    And the theme "Cosy" has:
      | what                             | is          |
      | Cheer, 1,000 or more's animation | Fireworks   |
      | Raid's animation                 | Creeper pop |
    When Kettle_Kat cheers 999 bits
    And Rookwood cheers 1000 bits
    Then the alerts play with:
      | who        | alert | animation |
      | Kettle_Kat | cheer | Cosy's    |
      | Rookwood   | cheer | Fireworks |
    When I delete the size "1,000 or more" of the cheer alert
    Then the theme "Cosy" has:
      | what                             | is           |
      | Cheer, 1,000 or more's animation | no such size |
    When I delete the animation "Creeper pop"
    And OtherStreamer raids me with 42 viewers
    Then the alerts play with:
      | who           | alert | animation |
      | OtherStreamer | raid  | Cosy's    |
