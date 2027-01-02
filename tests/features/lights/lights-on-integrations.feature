Feature: Integrations and the pages of my lights show what I have, and what is wrong

  @screen @lights/integrations-offers-lights
  Scenario: Integrations offers the lights in my home
    Given Philips Hue isn't connected
    And Home Assistant isn't connected
    When I open the Integrations page
    Then the page says "Donation, charity and Discord services, and the lights in your home."
    And "Philips Hue lights" says "Colours, scenes and flashes from your rules and commands. Talks to your Hue Bridge on your home network."
    And "Home Assistant" is in the list

  @screen @lights/hue-card
  Scenario: A card sums up what is connected
    Given Philips Hue has:
      | what   | is       |
      | Name   | Upstairs |
      | Rooms  | 3        |
      | Lights | 11       |
    And Home Assistant has:
      | what    | is   |
      | Name    | Home |
      | Lights  | 3    |
      | Scripts | 2    |
    When I open the Integrations page
    Then these say:
      | what               | says                            |
      | Philips Hue lights | “Upstairs” · 3 rooms, 11 lights |
      | Philips Hue lights | Manage                          |
      | Home Assistant     | “Home” · 3 lights, 2 scripts    |

  @screen @lights/hue-card-needs-me
  Scenario Outline: The card and the page say what is wrong with <card>: <state>
    Given Integrations has <service> as "<state>"
    When I open the Integrations page
    Then these say:
      | what   | says      |
      | <card> | Needs you |
      | <card> | <line>    |
    When I open the <card> page
    Then the page says "<title>"
    And I can press "<button>"

    Examples:
      | service        | card               | state                       | line                                   | title                                      | button                  |
      | Philips Hue    | Philips Hue lights | Not answering               | Not answering at 192.168.1.20          | Your Hue Bridge isn't answering            | Try again               |
      | Philips Hue    | Philips Hue lights | Not answering               | Not answering at 192.168.1.20          | Your Hue Bridge isn't answering            | Find it again           |
      | Philips Hue    | Philips Hue lights | Another bridge answers      | A different bridge answers: pair again | This isn't the bridge you paired           | Pair again              |
      | Philips Hue    | Philips Hue lights | Needs pairing again         | Needs pairing again                    | Your Hue Bridge needs pairing again        | Pair again              |
      | Home Assistant | Home Assistant     | Not answering               | Not answering at ha.local:8123         | Home Assistant isn't answering             | Try again               |
      | Home Assistant | Home Assistant     | Signed out                  | Signed out: sign in again              | Home Assistant ended ShowSteward's sign-in | Sign in again           |
      | Home Assistant | Home Assistant     | Its certificate has changed | Its certificate has changed: check it  | Home Assistant's certificate has changed   | Look at the certificate |

  @screen @lights/why-pair-again
  Scenario Outline: The page says why my bridge needs pairing again, when <what happened>
    Given Philips Hue is connected
    And I have the rule "Pink office", with:
      | step               | does         |
      | Philips Hue lights | Office, pink |
    When <what happened>
    And the rule "Pink office" runs
    And I open the Philips Hue lights page
    Then the page says "Your Hue Bridge needs pairing again"
    And the page says "<why>"
    And I can press "Pair again"

    Examples:
      | what happened                             | why                                                                                                                                                     |
      | Philips Hue no longer accepts ShowSteward | It no longer accepts ShowSteward's key, perhaps because ShowSteward was removed in the Hue app. Rules carry on without the lights until you pair again. |
      | I put my backup back on a new computer    | Its key isn't in this PC's secure store, so ShowSteward can't use it. Rules carry on without the lights until you pair again.                           |

  @screen @lights/pair-again-no-age
  Scenario: Pairing again doesn't ask my age again
    Given Integrations has Philips Hue as "Another bridge answers"
    And I am on the Philips Hue lights page
    When I press "Pair again"
    Then ShowSteward is asked to "Look for my bridge"
    And the page doesn't say "18 or over"

  @screen @lights/hue-page-lists
  Scenario: The Philips Hue page, from what my bridge has to disconnecting it
    Given Philips Hue has:
      | what      | is                            |
      | Name      | Upstairs                      |
      | Address   | 192.168.1.20                  |
      | Connected | 22 December 2026              |
      | Rooms     | Office (4 lights), and 2 more |
      | Zones     | Desk                          |
      | Lights    | 11                            |
      | Scenes    | Party, and 4 more             |
    When I open the Philips Hue lights page
    Then the page says:
      | words                                                                               |
      | Hue Bridge “Upstairs”                                                               |
      | 192.168.1.20                                                                        |
      | 22 December                                                                         |
      | Office (4 lights)                                                                   |
      | Desk                                                                                |
      | Party                                                                               |
      | ShowSteward works with Philips Hue. It isn't made by Signify, who make Philips Hue. |
    When I choose "Office" for "Room to flash"
    And I press "Flash it"
    Then I am told "The office lights breathed once"
    When I press "Read the lists again"
    Then I am told "Read again from your bridge: 3 rooms, 1 zone, 11 lights, 5 scenes"
    When I press "Disconnect"
    Then I am asked "Disconnect your Hue Bridge?"
    And the page says "ShowSteward forgets the bridge's key. Steps that use the lights need a look until you pair again."
    And ShowSteward isn't asked to do anything
    When I answer "Disconnect"
    Then I am told "Disconnected. Steps that used the lights now need a look."

  @screen @68/home-assistant-page
  Scenario: The Home Assistant page, from what my rules can use to disconnecting it
    Given Home Assistant has:
      | what            | is                       |
      | Areas           | 6                        |
      | Lights          | Office lamp, and 13 more |
      | Scenes          | 3                        |
      | Scripts         | 2                        |
      | Actions         | 8                        |
      | Own certificate | Trusted                  |
    When I open the Home Assistant page
    Then these say:
      | what    | says |
      | Areas   | 6    |
      | Lights  | 14   |
      | Scenes  | 3    |
      | Scripts | 2    |
      | Actions | 8    |
    And the page says "its own certificate, trusted on this PC"
    And I can press "Sign in again"
    When I choose "Office lamp" for "Light to flash"
    And I press "Flash it"
    Then I am told "Office lamp flashed once"
    When I press "Read the lists again"
    Then I am told "Read again from Home Assistant: 6 areas, 14 lights, 3 scenes, 2 scripts, 8 actions"
    When I press "Disconnect"
    Then I am asked "Disconnect Home Assistant?"
    And the page says "ShowSteward asks Home Assistant to end its sign-in, then forgets it. Steps that use Home Assistant need a look until you sign in again."
    And ShowSteward isn't asked to do anything
    When I answer "Disconnect"
    Then I am told "Disconnected. Steps that used Home Assistant now need a look."

  @screen @lights/disconnected-no-answer-said
  Scenario: I am told when Home Assistant couldn't be asked to end the sign-in
    Given Integrations has Home Assistant as "Not answering"
    And I am on the Home Assistant page
    When I press "Disconnect"
    And I answer "Disconnect"
    Then I am told "Disconnected. Steps that used Home Assistant now need a look."
    And I am told "Home Assistant didn't answer, so ShowSteward is still listed there. You can remove it under your profile's Security tab in Home Assistant."
