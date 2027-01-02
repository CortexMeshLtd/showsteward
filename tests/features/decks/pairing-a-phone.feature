Feature: Turning on the web deck, and pairing a phone

  @screen @9n/switch-on-web-deck @decks/web-deck-starts-off @decks/who-can-reach-the-deck @decks/web-deck-card-buttons @decks/new-code-by-itself
  Scenario: Switching the web deck on for the first time, and the codes it shows
    Given I have just installed ShowSteward
    When I open the Decks page
    Then "Web deck" is off
    And the page has no "New code"
    And the page says:
      | words                                                                                                                                                                                                                                        |
      | Paired devices · 0                                                                                                                                                                                                                           |
      | Only on your home network                                                                                                                                                                                                                    |
      | The web deck is switched off until you turn it on here. It can only be reached from devices on your own Wi-Fi, never from the internet, and only by devices you have paired. It isn't encrypted (http), so use it only on your home network. |
    When I turn on "Web deck"
    Then the page shows a QR code, with an address and six digits below it
    And the page says "Can't scan?"
    And the page says "New code in 2:00"
    And I can press "Choose its buttons"
    When 2 minutes pass
    Then the page shows a different code
    And the page says "New code in 2:00"
    When I press "New code"
    Then the page shows a different code
    When "iPhone · Safari" types the code
    Then the page shows a different code

  @core @decks/same-check-code-on-both @decks/a-code-works-once @decks/paired-after-a-restart @9n/web-deck-off
  Scenario: Pairing a phone: nothing before I allow it, and still paired after a restart or the web deck off and on
    Given the Decks page shows a code
    When "iPhone · Safari" types the code
    Then I am asked 'Allow "iPhone · Safari" to control ShowSteward?'
    And my PC and "iPhone · Safari" show the same four digits
    And "iPhone · Safari" can't press its buttons
    When I answer "Allow"
    Then "iPhone · Safari" can press its buttons
    When "Pixel 8 · Chrome" types the code that "iPhone · Safari" used
    Then "Pixel 8 · Chrome" is told "That code has run out or has been used. Make a new one on your PC, in Studio → Connections → Decks."
    When ShowSteward restarts
    Then "iPhone · Safari" can press its buttons
    When I turn off "Web deck"
    And I turn on "Web deck"
    Then my paired devices are:
      | name            |
      | iPhone · Safari |
    And "iPhone · Safari" can press its buttons

  @core @decks/two-phones-with-one-name @9n/revoke-and-refuse @decks/revoked-stays-revoked
  Scenario: Two phones of the same kind, and taking one off for good
    Given "iPhone · Safari" is paired
    When another "iPhone · Safari" is paired
    Then my paired devices are:
      | name              |
      | iPhone · Safari   |
      | iPhone · Safari 2 |
    When I revoke "iPhone · Safari"
    Then "iPhone · Safari" can't press its buttons
    And "iPhone · Safari 2" can press its buttons
    And my paired devices are:
      | name              |
      | iPhone · Safari 2 |
    When ShowSteward restarts
    Then "iPhone · Safari" can't press its buttons

  @core @decks/refused-phone-gets-nothing
  Scenario Outline: A phone I don't allow gets nothing
    Given the Decks page shows a code
    And "Pixel 8 · Chrome" has typed the code
    When <what happens>
    Then I have no paired devices
    And "Pixel 8 · Chrome" can't press its buttons

    Examples:
      | what happens                                         |
      | I answer "Refuse"                                    |
      | "Pixel 8 · Chrome" cancels as I am answering "Allow" |
      | 2 minutes pass                                       |
      | I turn off "Web deck"                                |

  @core @decks/code-runs-out @decks/code-gone-when-page-closes @decks/many-phones-guessing-ends-the-code
  Scenario Outline: A code that no longer works
    Given the Decks page shows a code
    When <what happens>
    And "Pixel 8 · Chrome" types the code
    Then "Pixel 8 · Chrome" is told "That code has run out or has been used. Make a new one on your PC, in Studio → Connections → Decks."
    And I am not asked anything

    Examples:
      | what happens                                    |
      | 2 minutes pass                                  |
      | I leave the Decks page                          |
      | 6 strangers on my Wi-Fi each type 5 wrong codes |

  @core @decks/five-wrong-codes
  Scenario: Guessing the code shuts out only the one guessing
    Given the Decks page shows a code
    And "Stranger · Chrome" has typed 5 wrong codes
    When "Stranger · Chrome" types the code
    Then "Stranger · Chrome" is told "Too many wrong codes from this device. Press New code on your PC, then type that one."
    And I am not asked anything
    When "Pixel 8 · Chrome" types the code
    Then I am asked 'Allow "Pixel 8 · Chrome" to control ShowSteward?'

  @core @decks/nothing-answers-while-off @decks/who-gets-an-answer
  Scenario Outline: Nobody reaches the web deck but devices on my home network, and only while it is on
    Given "Web deck" is <switch>
    When "<who>" opens the web deck's address
    Then "<who>" gets "<what>"

    Examples:
      | switch | who                               | what                                                    |
      | off    | a phone on my home Wi-Fi          | nothing                                                 |
      | on     | a phone on my home Wi-Fi          | the web deck's page                                     |
      | on     | somebody on the internet          | Only devices on your home network can use the web deck. |
      | on     | another website open on my own PC | Requests from other web pages are not accepted.         |

  @screen @decks/allow-question-on-the-pc @decks/esc-refuses-a-phone @decks/told-it-is-paired @decks/told-it-is-revoked
  Scenario: What my PC asks and says as I refuse a phone, allow it and take it off
    Given I am on the Decks page
    When "Pixel 8 · Chrome" asks to be paired, with the check code "4821"
    Then I am asked 'Allow "Pixel 8 · Chrome" to control ShowSteward?'
    And the page says "4821"
    When I press the key "Esc"
    Then ShowSteward is asked to "Refuse the phone"
    And I am told "Refused. Nothing was paired"
    When "Pixel 8 · Chrome" asks to be paired, with the check code "7306"
    And I answer "Allow"
    Then I am told "Pixel 8 · Chrome is paired"
    And the page says "Paired devices · 1"
    When I press "Revoke" on "Pixel 8 · Chrome"
    Then I am told "Pixel 8 · Chrome revoked. It will need pairing again."
    And the page says "Paired devices · 0"

  @screen @decks/refused-phone-is-told @decks/iphone-home-screen
  Scenario Outline: What the phone says once it is refused, and once it is paired
    Given a phone, "<phone>", is waiting for my PC to answer
    When my PC says no
    Then the page says "Not allowed"
    And the page shows no deck buttons
    When it asks again, and my PC says yes
    Then the page says "Add this page to your home screen."
    And the page <says> "The first time you open it there, it has to be paired once more, with a new code from your PC."

    Examples:
      | phone         | says        |
      | iPhone        | says        |
      | Android phone | doesn't say |

  @screen @decks/phone-cannot-reach @decks/phone-comes-back @decks/pc-goes-quiet @decks/revoked-phone-is-told
  Scenario: The phone's page when it loses my PC, finds it again, and is taken off
    Given my web deck is open
    And alerts are playing
    When I turn off "Web deck"
    And 3 seconds pass
    Then the page says "Can't reach ShowSteward"
    And the page shows no deck buttons
    When I pause alerts on the dashboard
    And I turn on "Web deck"
    And 3 seconds pass
    Then the page shows my deck buttons, with nothing pressed on the phone
    And on my phone, "Pause alerts" is "lit"
    When my phone hears nothing from my PC for 30 seconds
    Then the page says "Can't reach ShowSteward"
    When my phone hears from my PC again
    Then the page shows my deck buttons, with nothing pressed on the phone
    When my PC revokes my phone
    Then the page says "This device was removed"

  @screen @9n/pair-with-typed-code @9n/edit-deck-layout
  Scenario: Pairing a phone by typing the code, and changing a button on it from my PC
    Given I am on the Decks page
    When I turn on "Web deck"
    And I type the page's code on my phone, and ask to be paired
    And I answer "Allow"
    Then my phone's page says "Paired"
    When I press "Open the deck" on my phone's page
    Then my phone's page has the button "Skip alert"
    And "iPhone · Safari" says "In use"
    When I open the Deck layout page
    And I change the Label of "Skip alert" to "Next one" on the "phone" layout
    And 1 second passes
    Then the page says "Saved. Paired devices update straight away."
    And my phone's page has the button "Next one"

  @by-hand @to-build @9n/pair-with-phone-camera @9n/use-on-real-phone @decks/real-pc-sleeps @9n/other-networks-blocked
  Scenario: My own phone: its camera, its buttons, my PC asleep, and other networks
    Given the Decks page shows a QR code
    When I point my phone's camera at it and open what it finds
    Then the phone shows the same check code as my PC
    When I press "Allow" on my PC, then tap the deck's buttons and swipe between its pages
    Then its deck opens, and every tap is answered at once
    And I can read it in the dark and in sunlight
    When I put my PC to sleep for a minute and wake it
    Then the phone said "Can't reach ShowSteward" within about half a minute
    And its deck came back by itself
    When I open its address on mobile data with the Wi-Fi off, and then on a guest network
    Then the page doesn't open on either

  @by-hand @to-build @decks/real-tablet
  Scenario: A real tablet
    Given I paired a tablet the way I paired my phone
    When I open its deck
    Then the tablet layout shows, with chat and events at the side
