Feature: Connect my Philips Hue lights

  @core @68/bridge-found @68/bridge-button-pressed
  Scenario: My bridge is found at home, and its button connects it
    Given my home network has:
      | what       | name     | address      |
      | Hue Bridge | Upstairs | 192.168.1.20 |
    When I look for my Hue Bridge
    Then ShowSteward finds:
      | name     | address      |
      | Upstairs | 192.168.1.20 |
    And Signify's finder has been asked 0 times
    When I connect to "192.168.1.20"
    And 30 seconds pass
    And I press the button on my bridge
    Then Philips Hue isn't connected
    When 31 seconds pass
    And I press "Try again"
    And I press "Stop looking"
    And I press the button on my bridge
    Then Philips Hue isn't connected
    When I connect to "192.168.1.20"
    And I press the button on my bridge
    Then Philips Hue is connected
    And "My bridge's key" is in my computer's secure store
    And "My bridge's key" is in none of ShowSteward's files

  @core @lights/no-bridge-found
  Scenario: No bridge is found, and I type its address
    Given my home network has:
      | what                           | name       | address      |
      | Hue Bridge that can't be found | Downstairs | 192.168.1.30 |
    When I look for my Hue Bridge
    Then ShowSteward finds nothing
    And Signify's finder has been asked 1 time
    When 5 minutes pass
    And I press "Look again"
    Then ShowSteward finds nothing
    And Signify's finder has been asked 1 time
    When my home network has:
      | what                           | name       | address      |
      | Hue Bridge that can't be found | Downstairs | 192.168.1.30 |
      | Hue Bridge                     | Upstairs   | 192.168.1.20 |
    And I press "Look again"
    Then ShowSteward finds:
      | name     | address      |
      | Upstairs | 192.168.1.20 |
    When I connect to "192.168.1.30"
    And I press the button on my bridge
    Then Philips Hue is connected

  @core @lights/wrong-bridge-address
  Scenario Outline: I am told what is wrong with the address "<address>"
    Given my home network has:
      | what   | name   | address     |
      | Router | Router | 192.168.1.1 |
    When I look for my Hue Bridge
    And I connect to "<address>"
    Then I am told "<words>"

    Examples:
      | address      | words                                                                                         |
      | the hall     | That isn't an address ShowSteward can use. Type it as 192.168.1.40.                           |
      | 192.168.1.99 | Nothing answered at 192.168.1.99. Check the router, and that the bridge's second light is on. |
      | 192.168.1.1  | That isn't a Hue Bridge.                                                                      |

  @screen @lights/button-not-heard-banner
  Scenario: I say I am 18, and have 30 seconds to press the button
    Given my home network has:
      | what       | name     | address      |
      | Hue Bridge | Upstairs | 192.168.1.20 |
    When I open the Philips Hue lights page
    And 3 seconds pass
    Then I can't press "Next"
    When I turn on "I'm 18 or over, as Signify's terms for Hue ask"
    And I press "Next"
    Then the page counts down 30 seconds
    When 30 seconds pass
    Then the page says "The bridge didn't hear its button"
    When I press "Try again"
    Then the page counts down 30 seconds

  @screen @lights/note-shown-once
  Scenario: The note about light effects is shown once
    Given Philips Hue is connected
    And I haven't read "About light effects"
    When I open the Philips Hue lights page
    Then the page says "Flashing lights and fast colour changes can cause discomfort, and in rare cases seizures."
    When I press "OK"
    And I go to another page and come back
    Then the page doesn't say "About light effects"

  @core @lights/note-before-first-use
  Scenario: The lights wait until I have read the note about light effects
    Given Philips Hue is connected
    And I haven't read "About light effects"
    And I have the rule "Pink office", with:
      | step               | does         |
      | Philips Hue lights | Office, pink |
    When I test the rule "Pink office"
    Then nothing is sent to Philips Hue
    And I am told "Read the note about light effects first, in Integrations, Philips Hue lights."

  @by-hand @68/real-hue-bridge @to-build
  Scenario: My real lights do what a rule says
    Given I connected a real Philips Hue Bridge with its button
    And a rule turns a room pink, turns on one of my Hue scenes, flashes, and puts the room back
    When I press "Test this rule"
    Then the room does each in turn
    And it ends as it was before
