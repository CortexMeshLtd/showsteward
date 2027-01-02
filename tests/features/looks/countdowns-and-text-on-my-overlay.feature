Feature: Countdowns and text on my overlay

  @core @9d/countdown-runs @looks/countdown-stopped
  Scenario: Start a countdown, have it outlive a restart, and stop one
    Given I have the countdown "Nether trip in" on my overlay
    When I start the countdown "Nether trip in" for "1 minute"
    Then on stream, "Nether trip in" says "01:00"
    When 1 minute passes
    Then the countdown "Nether trip in" has reached zero
    When I start the countdown "Nether trip in" for "10 minutes"
    And 4 minutes pass
    And ShowSteward restarts
    Then on stream, "Nether trip in" says "06:00"
    When 6 minutes pass
    Then the countdown "Nether trip in" has reached zero
    When I start the countdown "Nether trip in" for "1 minute"
    And I press "Stop" on "Nether trip in"
    Then on stream, "Nether trip in" isn't showing

  @core @looks/how-long-a-countdown-can-be
  Scenario Outline: How long a countdown can be
    Given I have the countdown "Nether trip in" on my overlay
    When I start the countdown "Nether trip in" for "<time>"
    Then on stream, "Nether trip in" <is it> showing

    Examples:
      | time      | is it |
      | 0 seconds | isn't |
      | 1 second  | is    |
      | 30 days   | is    |
      | 31 days   | isn't |

  @screen @9d/rule-at-countdown-zero @looks/countdown-says-how-it-is-doing
  Scenario: A countdown's settings say how it is doing, and make a rule for when it ends
    Given I have the countdown "Nether trip in" on my overlay
    When I open the settings of the widget "Nether trip in"
    Then "Run it" says "Not running: it shows nothing"
    When I start the countdown "Nether trip in" for "1 minute"
    Then "Run it" says "Reaches zero in 1 minute"
    When 61 seconds pass
    Then "Run it" says "It has reached zero"
    When I press "Make a rule for it"
    Then the rule editor opens on "When Nether trip in reaches zero"
    And the list "Counters" has these among others:
      | choice            |
      | Start a countdown |

  @core @looks/rule-runs-at-countdown-zero
  Scenario: A rule runs when its own countdown reaches zero, and never late
    Given I have the countdown "Nether trip in" on my overlay
    And I have the countdown "Break ends in", with:
      | what          | is       |
      | At zero, show | Back now |
    And I have the rule "Off we go", with:
      | what                | is                            |
      | When                | "Nether trip in" reaches zero |
      | Send a chat message | Off we go!                    |
    When I start the countdown "Break ends in" for "1 minute"
    And 1 minute passes
    Then on stream, "Break ends in" says "Back now"
    And nothing is said in chat
    When I start the countdown "Nether trip in" for "1 minute"
    And 1 minute passes
    Then ShowSteward says "Off we go!" in chat
    When I start the countdown "Nether trip in" for "1 minute"
    And I close ShowSteward
    And 2 minutes pass
    And I start ShowSteward
    Then the countdown "Nether trip in" has reached zero
    And nothing is said in chat

  @core @real-overlay @looks/text-fits-on-stream
  Scenario Outline: A text with more words than fit is drawn smaller on stream, with no line cut through
    Given the theme "<theme>" is on stream
    And I have the widget "Text", with:
      | what      | is        |
      | On a card | <card>    |
      | Text size | <size>    |
      | Label     | Tonight   |
      | Text      | Back soon |
    When the words of my text widget are 160 letters
    Then every line of "Text" is whole on stream, and smaller than "Back soon" was
    When I change the widget "Text" to have:
      | what | is        |
      | Text | Back soon |
    Then "Text" is as large on stream as it was at first

    Examples:
      | theme            | card | size |
      | Marquee          | off  | 48   |
      | Cosy             | on   | 35   |
      | Ammo crate       | on   | 35   |
      | Blueprint        | off  | 48   |
      | Bramble          | on   | 80   |
      | Night tape       | off  | 48   |
      | Heritage stripes | on   | 35   |
      | Stained glass    | on   | 35   |

  @core @real-overlay @looks/text-fits-as-it-changes
  Scenario: Words that change while I'm live are made to fit again
    Given I am live
    And I have the widget "Text", with:
      | what | is                                                   |
      | Text | Top: {top_cheerer} · {top_gifter} · {top_donation}   |
    When Kettle_Kat cheers 1200 bits
    And Rookwood donates £5.00 on Ko-fi
    And SubSam gifts 6 subs
    Then every line of "Text" is whole on stream, and smaller than "Top:" was

  @screen @real-overlay @looks/text-too-long-says-so
  Scenario: So many words that nobody could read them
    Given I have the widget "Text", with:
      | what | is        |
      | Text | Back soon |
    When I open the settings of the widget "Text"
    Then the page doesn't say "Too many words for this box"
    When the words of my text widget are 900 letters
    Then the page says "Too many words for this box"
    And every line of "Text" is whole on stream, and ends in "…"
    When I change the widget "Text" to have:
      | what | is              |
      | Text | Back in a while |
    Then the page doesn't say "Too many words for this box"

  @core @real-overlay @looks/my-own-text-html-keeps-its-size
  Scenario: My own HTML for a text keeps the size I gave its words
    Given the theme "My Marquee" is on stream
    And in the theme "My Marquee", "Text" is drawn with "words of 40 px"
    And I have the widget "Text", with:
      | what | is        |
      | Text | Back soon |
    When the words of my text widget are 160 letters
    Then "Text" is as large on stream as it was at first

  @screen @9d/text-widget-card
  Scenario: Put my text on a card with a label, and see it in my HTML's preview
    Given the theme "Neon" is on stream
    And I have the widget "Text", with:
      | what | is                    |
      | Text | Building the workshop |
    When I open the settings of the widget "Text"
    Then the page has no "Label"
    When I turn on "On a card"
    And I type "Tonight" in "Label"
    And I press the key "Enter"
    Then on stream, "Text" says "Tonight, Building the workshop"
    And on stream, "Text" is drawn with "Neon's HTML"
    When I open the HTML of "Text" in "My Marquee"
    Then the preview shows "Building the workshop"
