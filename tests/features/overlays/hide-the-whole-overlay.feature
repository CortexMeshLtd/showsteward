Feature: Hide the whole overlay

  Background:
    Given OBS has the scenes:
      | scene  | layout | sources |
      | Gaming | Main   | ShowSteward Music |
      | BRB    | Main   | ShowSteward Music |
    And the layout "Main" has:
      | widget     | is      |
      | Alerts     | showing |
      | Goal bar   | showing |
      | Text       | showing |
      | Emote wall | showing |

  @core @32e/whole-overlay-hidden
  Scenario: A rule hides everything, whatever comes, until I show it again
    Given I have these rules:
      | name    | step                   |
      | Hide it | Hide the whole overlay |
    When the rule "Hide it" runs
    Then nothing shows on stream
    When I switch to the scene "BRB"
    And Kettle_Kat follows me
    Then nothing shows on stream
    And viewers hear nothing
    And Activity has:
      | line                | note                              |
      | Kettle_Kat followed | Not shown: the overlay was hidden |
    When the rule "Hide it" runs
    Then the rule "Hide it" says "The overlay was already hidden."
    And nothing shows on stream
    When I press "Show it"
    Then on stream, "Goal bar" is showing
    And on stream, "Text" is showing
    And on stream, "Alerts" isn't showing
    When Rookwood follows me
    Then on stream, "Alerts" is showing

  @core @overlays/sound-while-overlay-hidden
  Scenario: What rules and commands say while the overlay is hidden, which ends at a restart
    Given I am live
    And music is playing
    And the music is at 80
    And I have these rules:
      | name    | step                        | from the template            |
      | Hide it | Hide the whole overlay      |                              |
      | Chime   | Play the sound "Soft chime" |                              |
      | Ads     |                             | Count down while an ad plays |
      | Wall    | Emote wall on or off: On    |                              |
    When the rule "Hide it" runs
    And the rule "Chime" runs
    Then the rule "Chime" says "Not played: the overlay was hidden"
    And viewers can't hear "Soft chime"
    And the music is at 80
    When an ad break of 90 seconds starts
    And 1 second passes
    Then the rule "Ads" says "Not shown: the overlay was hidden"
    And nothing shows on stream
    When the rule "Wall" runs
    Then the rule "Wall" says "The emote wall is on. Not shown: the overlay was hidden."
    When ShowSteward restarts
    Then on stream, "Goal bar" is showing

  @core @overlays/overlay-hidden-for-a-while
  Scenario Outline: The overlay comes back by itself after the time set, and what is asked for meanwhile
    Given I have these rules:
      | name    | step                                  |
      | Hide it | Hide the whole overlay for 90 seconds |
      | Another | <another>                             |
    When the rule "Hide it" runs
    And 60 seconds pass
    Then nothing shows on stream
    When the rule "Another" runs
    And 29 seconds pass
    Then on stream, "Goal bar" <after 89 seconds> showing
    When 2 seconds pass
    Then on stream, "Goal bar" <after 91 seconds> showing
    When 60 seconds pass
    Then on stream, "Goal bar" <after 151 seconds> showing

    Examples:
      | another                               | after 89 seconds | after 91 seconds | after 151 seconds |
      | Say "Hello"                           | isn't            | is               | is                |
      | Hide the whole overlay for 90 seconds | isn't            | isn't            | is                |
      | Hide the whole overlay                | isn't            | isn't            | isn't             |
      | Show the whole overlay                | is               | is               | is                |

  @core @overlays/panic-keeps-overlay-hidden
  Scenario: A rule can't bring back what the panic button hid, and Undo does
    Given I have these rules:
      | name    | step                   |
      | Show it | Show the whole overlay |
    When I set off panic
    And the rule "Show it" runs
    Then nothing shows on stream
    When I undo panic
    Then on stream, "Goal bar" is showing

  @core @overlays/deck-hides-overlay @overlays/deck-says-widget-shown
  Scenario: Deck buttons that hide and show the overlay and a widget say what they did
    Given the widget "Socials" is off
    And my phone's deck has the buttons:
      | button                            | label        | Each press                           |
      | Hide or show the whole overlay    | Overlay      | Switches it: shows it, then hides it |
      | Show or hide "Text: Socials"      | Socials on   | Shows it                             |
      | Hide Text: Socials for 20 seconds | Socials away | Hides it                             |
    When I press "Hide or show the whole overlay" on my phone
    Then my phone is told "Overlay hidden"
    And on my phone, "Hide or show the whole overlay" is "lit"
    When I press "Hide or show the whole overlay" on my phone
    Then my phone is told "Overlay showing"
    And on my phone, "Hide or show the whole overlay" is "plain"
    When I press 'Show or hide "Text: Socials"' on my phone
    Then my phone is told "Text: Socials shown"
    When I press 'Show or hide "Text: Socials"' on my phone
    Then my phone is told "Text: Socials was already showing"
    When I press "Hide Text: Socials for 20 seconds" on my phone
    Then my phone is told "Text: Socials hidden for 20 seconds"

  @screen @overlays/page-says-overlay-hidden
  Scenario: Overlay layouts says what a rule has hidden, and shows the overlay again
    Given I have these rules:
      | name      | step                   |
      | Hide text | Hide Text: Text        |
      | Hide it   | Hide the whole overlay |
    And I am on the Overlay layouts page
    When the rule "Hide text" runs
    Then "Text: Your words here" is grey
    When the rule "Hide it" runs
    Then the page says "The whole overlay is hidden"
    When I press "Show it"
    Then I am told "The overlay is showing again"
    And the page doesn't say "The whole overlay is hidden"
