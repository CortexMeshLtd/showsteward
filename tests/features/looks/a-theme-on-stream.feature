Feature: My theme on stream

  @core @9e/own-theme-in-use
  Scenario: My own theme on stream, through a change, a restart and another theme
    Given the theme "Marquee" is on stream
    And I have the layout "Main", with:
      | widget | place       |
      | Chat   | bottom left |
    And I have the theme "Creeper Cosy", with:
      | what                 | is            |
      | Alert card's picture | Pink card.png |
      | Chat's font          | BlockyCraft   |
      | Chat's size          | 150%          |
      | Widgets' accent      | green         |
    When I put the theme "Creeper Cosy" on stream
    Then on stream, the theme draws:
      | part       | what    | is            |
      | Alert card | Picture | Pink card.png |
      | Chat       | Font    | BlockyCraft   |
      | Chat       | Size    | 150%          |
      | Widgets    | Accent  | green         |
    When I change the theme "Creeper Cosy" to have:
      | what          | is          |
      | Chat's border | 6 px, green |
    And ShowSteward restarts
    Then the theme "Creeper Cosy" is on stream
    And on stream, the theme draws:
      | part | what   | is          |
      | Chat | Border | 6 px, green |
      | Chat | Size   | 150%        |
    When I put the theme "Clean" on stream
    Then on stream, the theme draws:
      | part | what | is  |
      | Chat | Size | 70% |
    And the layout "Main" has:
      | widget | place       |
      | Chat   | bottom left |

  # OBS is never refreshed in this story: the overlay takes each change by itself.
  @screen @9e/edit-updates-obs
  Scenario: OBS follows a colour I change
    Given the theme "Creeper Cosy" is on stream
    And my overlay is open in OBS
    When I open the theme "Creeper Cosy"
    And I choose "Chat"
    And I set "Text" to "#ffff00"
    Then on stream, the theme draws:
      | part | what | is      |
      | Chat | Text | #ffff00 |

  @screen @87/look-on-stream
  Scenario: A test shows my own card, and the rest of the alert is as it always is
    Given my theme "Creeper Cosy" has my own HTML for "Alert card"
    And the theme "Creeper Cosy" is on stream
    And I am on the Alerts page
    When I press "Test" on "Cheer"
    Then viewers see the whole alert 1 time, with:
      | card | seconds     |
      | mine | all of them |
    And the alert is as long as it always is
    And its sound plays 1 time

  @screen @real-overlay @looks/sparks-round-my-card
  Scenario: The sparks of an alert fly round my own card too
    Given my theme "Creeper Cosy" has my own HTML for "Alert card"
    And the theme "Creeper Cosy" is on stream
    When Kettle_Kat cheers 100 bits
    Then on stream, sparks fly round my card

  @screen @9e/chat-text-size
  Scenario: The chat's settings show the bigger text of my theme
    Given I have the theme "Creeper Cosy", with:
      | what        | is   |
      | Chat's size | 100% |
    And the theme "Creeper Cosy" is on stream
    And I have the widget "Chat"
    When I open the theme "Creeper Cosy"
    And I choose "Chat"
    And I set "Size" to "150%"
    Then "Size" is set to "150%"
    When I open the settings of the widget "Chat"
    Then the preview draws:
      | part | what | is   |
      | Chat | Size | 150% |

  @core @9e/theme-looks-follow-theme
  Scenario: One goal bar with HTML of its own, only in its theme
    Given I have the layout "Main", with:
      | widget   | name        |
      | Goal bar | Nether fund |
      | Goal bar | New mic     |
    And my theme "My Marquee" has my own HTML for:
      | widget      |
      | Goal bar    |
      | Nether fund |
    When I put the theme "My Marquee" on stream
    Then on stream, the theme draws:
      | part        | what | is                   |
      | Nether fund | HTML | mine for Nether fund |
      | New mic     | HTML | mine for Goal bar    |
    When I put the theme "Marquee" on stream
    Then on stream, the theme draws:
      | part        | what | is        |
      | Nether fund | HTML | Marquee's |
      | New mic     | HTML | Marquee's |

  @screen @looks/themes-with-a-full-disk
  Scenario: My disk is full when I put a theme on stream and make a new one
    Given the theme "Marquee" is on stream
    And I have the theme "Creeper Cosy"
    And my disk is full
    When I open the Themes page
    And I press "Use on stream" on "Creeper Cosy"
    Then I am told "The theme did not change"
    And "Marquee" says "On stream"
    When I open "Start from one of these"
    And I type "Creeper Night" in "Name"
    And I press "Create"
    Then I am told "The theme wasn't made"
    And "Name" has the words "Creeper Night"

  @screen @looks/pick-not-saved
  Scenario: My disk is full when I pick another animation for an alert
    Given I have the theme "Cosy" open
    And my disk is full
    When I choose "Alerts"
    And I choose "Raid"
    And I press "Change animation…"
    And I choose "Base animations" for "Folder"
    And I choose "Fireworks"
    Then I am told "Not saved: your disk is full"
    And I am told "It is kept until you close ShowSteward."

  @by-hand @87/heavy-look-in-real-obs @to-build
  Scenario: A theme of mine in a real OBS, with movement of its own and HTML that is far too heavy
    Given my overlay is open in OBS
    And I have a theme with my picture, my font and alerts that move by their own CSS
    When I put that theme on stream
    Then chat and widgets in OBS look as they did in the preview
    And my picture and my font are where I put them
    When I test an alert a few times
    Then its movement starts and ends with the alert each time
    When I give the donation alert 30 big blurs that move without end, and a tip arrives
    Then after about 3 seconds the built-in card takes over without a jump
    And the sound and the reading aloud are heard once and whole
    And the alert ends when it always did
