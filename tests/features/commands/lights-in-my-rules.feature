Feature: Lights in my rules, and on Home

  @screen @71/lights-on-home
  Scenario: Home lists my lights once they are connected, and says when they need me
    Given Discord is connected
    When I open the Home page
    And I open "What's set up"
    Then the page has no "Philips Hue lights"
    And the page has no "Home Assistant"
    When I connect Philips Hue
    And I connect Home Assistant
    Then "Philips Hue lights" comes after "Discord"
    And "Home Assistant" comes after "Philips Hue lights"
    And each of them says the same as its card on Integrations
    When Philips Hue doesn't answer
    Then "Philips Hue lights" says "Not answering · Needs you"
    When I press "Open" on "Philips Hue lights"
    Then the Philips Hue page opens
    When I open the Home page
    And I press "Open" on "Home Assistant"
    Then the Home Assistant page opens

  @core @71/rehearsal-real-lights @71/rehearsal-lists-step
  Scenario: A rehearsal changes my lights for real, and only lists what would leave my PC
    Given Philips Hue is connected
    And Discord is connected
    And I have the rule "Party", with:
      | what    | is                                  |
      | Trigger | Someone follows                     |
      | Step    | Lights: "Office", pink              |
      | Step    | Send a web request to "example.com" |
      | Step    | Post to Discord: "Welcome {user}!"  |
    And I started a rehearsal
    When I press "Follow" in the Rehearsal bar
    Then Philips Hue is sent:
      | what   | is     |
      | Lights | Office |
      | Colour | pink   |
    And no web request is sent
    And nothing is sent to Discord
    And the rehearsal lists what it didn't send:
      | what               |
      | Send a web request |
      | Post to Discord    |
    When I test the step "Post to Discord" of the rule "Party"
    Then I am told "Nothing goes to Discord during a rehearsal. Try again once it has ended."
    And nothing is sent to Discord

  @core @commands/turn-on-says-nothing-else
  Scenario: Turning lights on doesn't choose a colour or a brightness
    Given Philips Hue is connected
    And I have the rule "Lights on", with:
      | what    | is                   |
      | Trigger | Someone follows      |
      | Step    | Lights: "Office", on |
    When Kettle_Kat follows me
    Then Philips Hue is sent only:
      | what   | is     |
      | Lights | Office |
      | On     | on     |

  @by-hand @to-build @71/turn-on-keeps-colour
  Scenario: Real lights come back as they were
    Given real Hue lights that I turned off while they were dim and blue
    When a rule turns them on
    Then they are dim and blue again

  @core @71/room-found-by-name
  Scenario: A new bridge has a room of the same name
    Given I have the rule "Lights off", with:
      | what    | is                    |
      | Trigger | Someone follows       |
      | Step    | Lights: "Office", off |
    And I paired a new Hue Bridge with the rooms "Office, Kitchen"
    When Kettle_Kat follows me
    Then Philips Hue is sent only:
      | what   | is     |
      | Lights | Office |
      | On     | off    |
    When I test the rule "Lights off"
    Then the test says "Office (found by its name on the bridge paired now)"

  @screen @commands/step-says-found-by-name
  Scenario: The step says it found the room by its name
    Given I have the rule "Lights off", with:
      | what    | is                    |
      | Trigger | Someone follows       |
      | Step    | Lights: "Office", off |
    And I paired a new Hue Bridge with the rooms "Office, Kitchen"
    When I open the rule "Lights off"
    And I open "Philips Hue lights"
    Then the page says "Office (found by its name on your bridge now)"
    And ShowSteward isn't asked to do anything

  @core @commands/room-not-guessed
  Scenario Outline: ShowSteward never guesses which room
    Given I have the rule "Lights off", with:
      | what    | is                    |
      | Trigger | Someone follows       |
      | Step    | Lights: "Office", off |
    And I paired a new Hue Bridge with the rooms "<rooms>"
    When Kettle_Kat follows me
    Then nothing is sent to Philips Hue
    And the step "Lights" of the rule "Lights off" failed, as "The room Office isn't on your Hue Bridge any more."

    Examples:
      | rooms                   |
      | Kitchen                 |
      | Office, Office, Kitchen |
