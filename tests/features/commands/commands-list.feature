Feature: The list of my commands

  @screen @7/list-with-commands-reply
  Scenario: ShowSteward's own command is there from the start
    Given I have just installed ShowSteward
    When I open the Commands page
    Then "!commands" says "Chat reply: a list of the commands that are switched on"
    When I open the menu of "New command"
    Then I can press "Add from a pack"
    When I press "Share as a pack"
    Then the page says "You have no commands of your own to share yet."
    And I can't press "Export…"

  @screen @7/packs-with-no-commands
  Scenario: I have no commands
    Given I have no commands
    When I open the Commands page
    Then the page says "No commands yet"
    And I can press:
      | button          |
      | New command     |
      | Add from a pack |
    When I open the menu of "New command"
    Then I can't press "Share as a pack", as "no commands yet"

  @screen @7/filters-with-counts
  Scenario: Finding a command in the list
    Given I have these commands:
      | name     | also works as | does                        | costs | switched |
      | !discord | !server       | replies "Come and join us"  |       | on       |
      | !hype    |               | sends 14 chat messages      | 500   | on       |
      | !story   |               | replies with 500 characters |       | on       |
      | !old     |               | replies "Bye"               |       | off      |
      | !older   |               | replies "See you"           |       | off      |
    When the Studio is 1920 by 1080
    And I open the Commands page
    Then these say:
      | what        | says                       |
      | All         | 6                          |
      | Cost points | 1                          |
      | Off         | 2                          |
      | !hype       | 14 steps: 14 chat messages |
      | !hype       | 500                        |
    And every row of the list is one line high
    And words in the list that don't fit end with "…"
    When I choose "Off"
    Then the list has:
      | Command |
      | !old    |
      | !older  |

  @screen @commands/find-a-command
  Scenario: I search my commands by name, other name and reply
    Given I have these commands:
      | name     | also works as | does                       |
      | !discord | !server       | replies "Come and join us" |
      | !hello   |               | replies "Hi {user}"        |
    And I am on the Commands page
    When I type "disc" in "Search commands"
    Then the list has:
      | Command  |
      | !discord |
    When I type "serv" in "Search commands"
    Then the list has:
      | Command  |
      | !discord |
    When I type "join" in "Search commands"
    Then the list has:
      | Command  |
      | !discord |
    When I type "zebra" in "Search commands"
    Then the page says "No commands match"

  @core @7/uses-counted
  Scenario: The list says how often a command was used, and a test isn't a use
    Given I have the command "!hello", with:
      | what     | is |
      | Cooldown | 0  |
    And Rookwood said "!hello" in chat 2 times
    When Kettle_Kat says "!hello" in chat
    Then the command "!hello" has:
      | what      | is         |
      | Uses      | 3          |
      | Last used | Kettle_Kat |
    When I test the command "!hello"
    Then the command "!hello" has:
      | what | is |
      | Uses | 3  |

  @screen @commands/try-a-command
  Scenario: Trying a command says what happened, or why nothing did
    Given I have the command group "Quiet hours", with:
      | what           | is     |
      | On             | off    |
      | Commands in it | !quiet |
    And I have the command group "Raid tools", with:
      | what             | is       |
      | Who can use them | Mods     |
      | Commands in it   | !raidmsg |
    And I have these commands:
      | name   | switched |
      | !hello | on       |
      | !old   | off      |
    And I am on the Commands page
    When I press "Test" on "!hello"
    Then I am told "Reply shown in Chat"
    And I am told "Marked as a test. Nothing was sent to Twitch."
    When I press "Test" on "!old"
    Then I am told "!old did not run"
    And I am told "Turned off."
    When I press "Test" on "!quiet"
    Then I am told "Its group Quiet hours is off."
    When I press "Test" on "!raidmsg"
    Then I am told "Only for moderators or the broadcaster."

  @screen @commands/list-cannot-load
  Scenario: My commands can't be loaded
    Given ShowSteward doesn't answer the page
    When I open the Commands page
    And 10 seconds pass
    Then the page says "Your commands could not be loaded"
    And the page doesn't say "No commands yet"
