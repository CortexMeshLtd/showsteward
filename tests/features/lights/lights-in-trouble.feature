Feature: Rules carry on when my lights can't be reached, and nothing goes to the wrong place

  @core @68/bridge-unplugged @68/home-assistant-not-answering
  Scenario Outline: A rule carries on without <service>, and uses it again once it is back
    Given <service> is connected
    And I have the rule "Pink office", with:
      | step                | does         |
      | <step>              | Office, pink |
      | Send a chat message | Hello        |
    When <service> can't be reached
    And the rule "Pink office" runs
    Then ShowSteward says "Hello" in chat
    And Activity says "<not answering>"
    And Integrations has <service> as "Not answering"
    And "<what opens it>" is in my computer's secure store
    When <service> answers again
    And I press "Try again"
    Then Integrations has <service> as "Connected"
    When the rule "Pink office" runs
    Then the lights in "Office" are "pink"

    Examples:
      | service        | step               | what opens it             | not answering                                             |
      | Philips Hue    | Philips Hue lights | My bridge's key           | Your Hue Bridge isn't answering, so this step was skipped |
      | Home Assistant | Home Assistant     | My Home Assistant sign-in | Home Assistant isn't answering, so this step was skipped  |

  @core @70/sign-in-ended @lights/key-no-longer-accepted
  Scenario Outline: A rule says why its step was skipped once <service> no longer accepts ShowSteward
    Given <service> is connected
    And I have the rule "Pink office", with:
      | step   | does         |
      | <step> | Office, pink |
    When <service> no longer accepts ShowSteward
    And 20 seconds pass
    And the rule "Pink office" runs
    Then Activity says "<not accepted>"
    And Integrations has <service> as "<then it is>"
    When I connect <service>
    And the rule "Pink office" runs
    Then the lights in "Office" are "pink"

    Examples:
      | service        | step               | not accepted                                                                                                              | then it is          |
      | Philips Hue    | Philips Hue lights | Your Hue Bridge didn't accept ShowSteward's key, so this step was skipped. Pair again in Integrations, Philips Hue lights | Needs pairing again |
      | Home Assistant | Home Assistant     | Home Assistant ended ShowSteward's sign-in, so this step was skipped                                                      | Signed out          |

  @core @lights/home-assistant-page-trouble
  Scenario: ShowSteward notices by itself that Home Assistant has stopped
    Given Home Assistant is connected as "Sam"
    When Home Assistant can't be reached
    And 41 seconds pass
    Then Integrations has Home Assistant as "Not answering"
    And "My Home Assistant sign-in" is in my computer's secure store

  @core @lights/home-assistant-flash-it @68/hue-page-and-flash
  Scenario Outline: Flash it shows me which is which, and the lists are read again, on <service>
    Given <service> has:
      | what   | is     |
      | <kind> | <name> |
    When I choose "<name>" for "<box>"
    And I press "Flash it"
    Then <service> is sent:
      | what   | is      |
      | <name> | <flash> |
    When "<new>" is added in <service>
    And I press "Read the lists again"
    Then my rules can use "<new>"

    Examples:
      | service        | kind   | name        | box            | flash        | new    |
      | Philips Hue    | Rooms  | Office      | Room to flash  | Breathe once | Studio |
      | Home Assistant | Lights | Office lamp | Light to flash | Flash once   | Shelf  |

  @core @lights/hue-back-by-itself
  Scenario: My rules use my bridge again without me doing anything
    Given Philips Hue is connected
    And I have the rule "Pink office", with:
      | step               | does         |
      | Philips Hue lights | Office, pink |
    When Philips Hue can't be reached
    And the rule "Pink office" runs
    And Philips Hue answers again
    And 61 seconds pass
    Then Integrations has Philips Hue as "Connected"
    When the rule "Pink office" runs
    Then the lights in "Office" are "pink"

  @core @lights/bridge-found-at-new-address
  Scenario: Find it again finds my bridge at a new address, without its button
    Given Philips Hue is connected
    When my home network has:
      | what       | name     | address      |
      | Hue Bridge | Upstairs | 192.168.1.21 |
    And I press "Find it again"
    Then Integrations has Philips Hue as "Connected"
    And "Upstairs" says "192.168.1.21"

  @core @68/different-bridge-refused
  Scenario: Another bridge at the same address is sent nothing until I pair it
    Given Integrations has Philips Hue as "Another bridge answers"
    And I have the rule "Pink office", with:
      | step               | does         |
      | Philips Hue lights | Office, pink |
    When the rule "Pink office" runs
    Then nothing is sent to Philips Hue
    And Activity says "This isn't the bridge you paired, so this step was skipped"
    When I press "Pair again"
    And I press "Next"
    And I press the button on my bridge
    And the rule "Pink office" runs
    Then the lights in "Office" are "pink"

  @core @lights/clock-is-wrong
  Scenario: A wrong clock isn't taken for another bridge
    Given Philips Hue is connected
    And I have the rule "Pink office", with:
      | step               | does         |
      | Philips Hue lights | Office, pink |
    When my PC's clock is 30 years ahead
    And the rule "Pink office" runs
    Then Activity says "Your Hue Bridge's certificate has ended, going by this PC's clock, so this step was skipped. Check this PC's date and time"
    And Activity doesn't say "the bridge you paired"

  @core @lights/sign-in-stays-alive
  Scenario: A sign-in I don't use for a long while doesn't end while ShowSteward runs
    Given Home Assistant is connected as "Sam"
    And Home Assistant ends a sign-in that isn't used for 10 days
    And I have the rule "Pink office", with:
      | step           | does         |
      | Home Assistant | Office, pink |
    When 6 days pass
    And 6 days pass
    And the rule "Pink office" runs
    Then the lights in "Office" are "pink"
