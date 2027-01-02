Feature: A rule changes the lights in my home

  Background:
    Given Philips Hue is connected
    And Home Assistant is connected

  @core @68/hue-step-pink @68/home-assistant-step
  Scenario Outline: The lights change, then go back as they were, with <step>
    Given the lights in "Office" are "<before>"
    And I have the rule "Pink office", with:
      | step   | does                                          |
      | <step> | Office, pink at 80%, put back after 3 seconds |
    When I test the rule "Pink office"
    Then the lights in "Office" are "pink at 80%"
    When 3 seconds pass
    Then the lights in "Office" are "<before>"

    Examples:
      | step               | before                        |
      | Philips Hue lights | warm white at half brightness |
      | Home Assistant     | off                           |

  @core @lights/fan-put-back
  Scenario: Anything Home Assistant does can go back as it was
    Given I have the rule "Home", with:
      | step           | does                                                                         |
      | Home Assistant | Action "Fan: Turn on" for Desk fan, percentage 60, put back after 20 seconds |
    When I test the rule "Home"
    Then Home Assistant is sent:
      | what     | is         |
      | Desk fan | On, at 60% |
    When 20 seconds pass
    Then Home Assistant is sent:
      | what     | is  |
      | Desk fan | Off |

  @core @68/hue-scene-blink-fade
  Scenario Outline: What my bridge is sent: <does>
    Given I have the rule "Lights", with:
      | step               | does   |
      | Philips Hue lights | <does> |
    When the rule "Lights" runs
    And 10 seconds pass
    Then Philips Hue is sent:
      | what   | is     |
      | <room> | <sent> |

    Examples: The bridge ends the blinking by itself, so it is sent one thing
      | does                                              | room   | sent                        |
      | Office, scene Party, over 2 seconds               | Office | Scene Party, over 2 seconds |
      | Office, blink in pink for 2 seconds               | Office | Blink in pink for 2 seconds |
      | Office, off, with a fade of 2 seconds             | Office | Off, over 2 seconds         |
      | Hall, which has a white-only light, blink in pink | Hall   | Breathe once                |

  @core @lights/chat-cant-flood-bridge
  Scenario: Busy chat can't flood my bridge
    Given I have the command "!pink", with:
      | what               | is           |
      | Philips Hue lights | Office, pink |
      | Wait between uses  | None         |
    When Kettle_Kat says "!pink" in chat 10 times
    And 1 second passes
    Then Philips Hue is sent no more than 1 change a second for "Office"

  @core @lights/fan-at-60
  Scenario Outline: What Home Assistant is sent, and the rule carries on: <does>
    Given I have the rule "Home", with:
      | step                | does       |
      | Home Assistant      | <does>     |
      | Send a chat message | Good night |
    When the rule "Home" runs
    Then Home Assistant is sent:
      | what   | is     |
      | <what> | <sent> |
    And ShowSteward says "Good night" in chat

    Examples:
      | does                                                            | what      | sent                  |
      | Lights in Office, brightness 0%                                 | Office    | On, as dim as they go |
      | Action "Fan: Turn on" for Desk fan, percentage 60               | Desk fan  | On, at 60%            |
      | Action "Fan: Turn on" for Desk fan, as JSON: {"percentage": 60} | Desk fan  | On, at 60%            |
      | Scene Movie                                                     | Movie     | On                    |
      | Script Wind down, which takes 10 minutes                        | Wind down | Started               |

  @core @lights/home-assistant-refuses
  Scenario: I am told what Home Assistant didn't like
    Given I have the rule "Home", with:
      | step           | does                               |
      | Home Assistant | Action "Fan: Turn on" for Desk fan |
    When Home Assistant refuses, as "Entity not found"
    And the rule "Home" runs
    Then Activity says "Home Assistant refused it: Entity not found"

  @core @70/imported-step-waits @69/webhook-key-and-imported-request
  Scenario Outline: A step from somebody's file does nothing until I check it: <step>
    Given I have the file "friend.showsteward", with:
      | step   | does   |
      | <step> | <does> |
    When I choose the file "friend.showsteward"
    Then the Automation page says "Step 1 needs a look"
    When I test the rule "Friend's rule"
    Then the step "<step>" doesn't run
    And I am told "This step came from a file or an AI assistant, so it does nothing until you check it: open it in the rule editor and press Use this step."
    When I press "Use this step"
    Then the rule "Friend's rule" doesn't need a look
    When I test the rule "Friend's rule"
    Then the step "<step>" runs

    Examples:
      | step           | does                                              |
      | Home Assistant | Action "Fan: Turn on" for Desk fan, percentage 60 |
      | Web request    | POST to https://board.example                     |

  @screen @lights/hue-step-starts-as
  Scenario: New steps for my lights are ready to use
    Given Philips Hue has:
      | what  | is     |
      | Rooms | Office |
    And Home Assistant has:
      | what  | is              |
      | Areas | Hallway, Office |
    And I have the rule "Pink office" open
    When I choose "Philips Hue lights" for "Add a step"
    Then my settings are:
      | setting                  | is                    |
      | Room, zone or light      | Office · 4 lights     |
      | Do                       | Colour and brightness |
      | Pink                     | on                    |
      | Brightness               | 80%                   |
      | Fade                     | 0.4 seconds           |
      | Put them back afterwards | on                    |
      | After                    | 30                    |
    When I choose "Home Assistant" for "Add a step"
    Then my settings are:
      | setting                  | is                    |
      | Area or light            | Hallway · 1 light     |
      | Do                       | Colour and brightness |
      | Put them back afterwards | off                   |
    And the page says "0% is the dimmest the lights go: they stay on."
    When I choose "A scene" for "What"
    Then the page has no "Put them back afterwards"
    And the page says "Turns the scene on. A scene can't be put back afterwards."

  @screen @lights/find-the-fan
  Scenario: I set up any action, and a mistake in its JSON isn't saved
    Given Home Assistant has:
      | what   | is                           |
      | Lights | Corner desk light, Desk lamp |
      | Fans   | Desk fan                     |
    And I have the rule "Fan" open, on the action "Fan: Turn on"
    When I press "Add a target"
    And I type "desk" in "Find a target"
    Then "Desk fan" is first in the list
    When I choose "JSON" for "Details as"
    And I type '{"percentage": 60' in "Details as JSON"
    Then the page says "The details aren't valid JSON"
    When I press "Save"
    Then the page says "Not saved yet: the details aren't valid JSON"
    And the rule "Fan" is as I left it
