Feature: Sending a test from Overlay layouts to OBS

  Background:
    Given OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Breaks |
    And the scene on air is "Gameplay"
    And I have the layout "Main" open

  @screen @32c/send-test-to-obs
  Scenario: It asks before anything is sent
    When I press "Test"
    And I choose "Gift ×5"
    Then I am asked "Send this test to OBS?"
    And the page says "If you are live, viewers will see and hear it. Nothing is sent to Twitch."
    When I answer "Not now"
    Then "Send this test to OBS?" closes
    And ShowSteward isn't asked to do anything

  @screen @overlays/what-each-test-sends
  Scenario Outline: What each test sends to the overlay
    When I press "Test"
    And I choose "<test>"
    And I answer "Send test"
    Then ShowSteward is asked to "<asked to>", with:
      | what | is     |
      | From | <from> |
      | With | <with> |
    And I am told "Test sent. Look at the preview in OBS."

    Examples:
      | test        | asked to                | from                                    | with                  |
      | Follow      | Test the follow alert   | mossy_owl                               |                       |
      | Sub         | Test the resub alert    | Rookwood                                | 7 months              |
      | Gift ×5     | Test the gift alert     | alexplays                               | 5 subs                |
      | Cheer 500   | Test the cheer alert    | tin_can_tom                             | 500 bits              |
      | Raid 42     | Test the raid alert     | BlockByBlockBea                         | 42 viewers            |
      | Donation £5 | Test the donation alert | DeeDeeBricks                            | £5                    |
      | Long name   | Test the follow alert   | xX_TheLegendaryCreeperWhisperer_2009_Xx |                       |
      | Chat burst  | Show chat lines quickly | quietlurker22 first                     | 5 lines               |
      | Name tag    | Play an animation       | tin_can_tom                             | a name tag with !hype |

  @screen @overlays/test-that-cannot-show
  Scenario Outline: A test the layout on air can't show says so first
    Given <what is so>
    When I switch to the scene "BRB"
    And I press "Test"
    And I choose "<test>"
    Then the page says "This test will not show in OBS: Breaks, the layout showing there now, has <not>."

    Examples:
      | what is so                                  | test       | not                |
      | there is no "Alerts" in the layout "Breaks" | Gift ×5    | no Alerts element  |
      | there is no "Chat" in the layout "Breaks"   | Chat burst | no chat            |
      | "Effects" is hidden in the layout "Breaks"  | Name tag   | its effects hidden |

  @screen @overlays/test-with-no-overlay-open
  Scenario Outline: A test with OBS closed says nothing showed
    Given "Demo in OBS" is off
    And I have the widget "Chat"
    When I press "Test"
    And I choose "<test>"
    And OBS closes
    And I answer "Send test"
    Then I am told "No overlay page is open"
    And I am told "Nothing showed: OBS is not showing an overlay in the scene on air right now. Give that scene a layout, or open OBS, then try again."
    And the page doesn't say "Test sent. Look at the preview in OBS."
    When OBS opens
    Then nothing shows on stream

    Examples:
      | test       |
      | Chat burst |
      | Gift ×5    |

  @screen @overlays/test-of-an-alert-i-deleted
  Scenario: Tests of what I don't have
    Given I have no gift alerts
    And there is no "Counter" in the layout "Main"
    When I press "Test"
    Then I can't press "Counter +1", as "no counter in this layout"
    When I choose "Gift ×5"
    Then I am told "There is no gift ×5 alert to send"
    And ShowSteward isn't asked to do anything

  @screen @overlays/counter-test-is-real
  Scenario: Counter +1 really adds one, and can be taken back
    Given I have these counters:
      | name   | layout | is at |
      | Deaths | Main   | 0     |
    When I press "Test"
    And I choose "Counter +1"
    Then I am asked 'This really adds one to "Deaths" (now 0)'
    And the counter "Deaths" is at 0
    When I answer "Add one"
    Then I am told "Deaths is now 1"
    When I undo "Deaths is now 1"
    Then the counter "Deaths" is at 0

  @screen @real-overlay @32c/badges-in-chat-burst
  Scenario Outline: Badges in the overlay's chat are never a broken picture
    Given I am <signed in> to Twitch
    And Twitch's badge pictures <can> load
    And I have the widget "Chat"
    And "Demo in OBS" is off
    When the lines of "Chat burst" come into the overlay's chat
    Then on stream, "Chat" has:
      | who           | badge |
      | quietlurker22 | none  |
      | tin_can_tom   | <sub> |
      | teacup_dragon | none  |
      | alexplays     | <vip> |
      | quiet_harbour | none  |

    Examples:
      | signed in     | can   | sub                           | vip                |
      | signed in     | can   | my channel's subscriber badge | Twitch's VIP badge |
      | not signed in | can   | the word "Sub"                | the word "VIP"     |
      | signed in     | can't | the word "Sub"                | the word "VIP"     |

  @screen @real-overlay @overlays/cheer-picture-in-chat
  Scenario: Cheers and pretend subscribers in the overlay's chat
    Given I am signed in to Twitch
    And I have the widget "Chat"
    And "Demo in OBS" is off
    When Kettle_Kat says "Cheer100 nice one" in chat
    Then on stream, "Chat" has:
      | who        | says                                           |
      | Kettle_Kat | the cheer's picture, then 100, then "nice one" |
    When I start a rehearsal
    And a pretend subscriber says "hello" in chat
    Then on stream, "Chat" has:
      | who                  | badge                         | says                                           |
      | Kettle_Kat           | none                          | the cheer's picture, then 100, then "nice one" |
      | a pretend subscriber | my channel's subscriber badge | hello                                          |
