Feature: Command cooldowns

  @core @7/cooldown-for-viewers
  Scenario Outline: The same person uses a command twice quickly
    Given I have the command "!hello", with:
      | what                   | is          |
      | Cooldown               | 10          |
      | Mods skip the cooldown | <mods skip> |
    When <who> says "!hello" in chat 2 times
    Then ShowSteward answers <how often> times

    Examples:
      | who        | mods skip | how often |
      | Kettle_Kat | on        | 1         |
      | VipVera    | on        | 1         |
      | ModMina    | on        | 2         |
      | ModMina    | off       | 1         |

  @core @commands/two-kinds-of-cooldown
  Scenario Outline: One wait for everyone and one for each viewer, on one command or on all of them
    Given I have the command "!hello", with:
      | what                     | is     |
      | Cooldown                 | <own>  |
      | Cooldown for each viewer | <each> |
    And I have the command "!hug", with:
      | what     | is |
      | Cooldown | 0  |
    And "Between any two commands" is set to "<any two>"
    And "Before the same viewer can use another" is set to "<same viewer>"
    When Kettle_Kat says "!hello" in chat
    And <long> seconds pass
    And <who> says "<next>" in chat
    Then ShowSteward answers <how often> times

    Examples:
      | own | each  | any two | same viewer | long | who        | next   | how often |
      | 30  | 1 min | 0       | 0           | 29   | Rookwood   | !hello | 1         |
      | 30  | 1 min | 0       | 0           | 30   | Rookwood   | !hello | 2         |
      | 30  | 1 min | 0       | 0           | 59   | Kettle_Kat | !hello | 1         |
      | 30  | 1 min | 0       | 0           | 60   | Kettle_Kat | !hello | 2         |
      | 0   | 0     | 5       | 2 min       | 4    | Rookwood   | !hug   | 1         |
      | 0   | 0     | 5       | 2 min       | 5    | Rookwood   | !hug   | 2         |
      | 0   | 0     | 5       | 2 min       | 119  | Kettle_Kat | !hug   | 1         |
      | 0   | 0     | 5       | 2 min       | 120  | Kettle_Kat | !hug   | 2         |

  @core @commands/mods-start-the-cooldown
  Scenario: Somebody refused starts no cooldown, and a mod starts one without waiting for it
    Given I have the command "!hello", with:
      | what           | is   |
      | Who can use it | VIPs |
      | Cooldown       | 10   |
    When these people chat:
      | who      | says   |
      | Rookwood | !hello |
      | VipVera  | !hello |
    Then ShowSteward answers only VipVera
    When 10 seconds pass
    And ModMina says "!hello" in chat
    Then ShowSteward answers 1 time
    When 5 seconds pass
    And these people chat:
      | who     | says   |
      | VipVera | !hello |
      | ModMina | !hello |
    Then ShowSteward answers only ModMina

  @core @commands/clock-put-back
  Scenario: My computer's clock goes back an hour
    Given I have the command "!hello", with:
      | what     | is |
      | Cooldown | 15 |
    And Kettle_Kat said "!hello" in chat
    When my computer's clock goes back an hour
    And 16 seconds pass
    And Rookwood says "!hello" in chat
    Then ShowSteward answers Rookwood

  @screen @7/cooldown-for-every-command
  Scenario: I set a cooldown for every command, and each command says it
    Given I have the command "!hello"
    When I open the Commands page
    Then I can press "Cooldown for every command: none"
    When I press "Cooldown for every command: none"
    And I set "Between any two commands" to "soon"
    And I press "Save"
    Then I am told "Enter a number of seconds between any two commands using digits only."
    And ShowSteward isn't asked to do anything
    When I set "Between any two commands" to "5"
    And I set "Before the same viewer can use another" to "2"
    And I press "Save"
    Then I can press "Cooldown for every command: 5 s, 2 min each"

  @screen @commands/shared-cooldown-in-the-editor
  Scenario: A command says what every command waits, and I can change it from there
    Given "Between any two commands" is set to "5"
    And "Before the same viewer can use another" is set to "2"
    And I have the command "!hello"
    When I open the command "!hello"
    Then "When it runs" says "every command: 5 s, 2 min each"
    When I open "When it runs"
    Then "When it runs" says "every command: 5 s, 2 min each"
    When I press "Cooldown for every command: 5 s, 2 min each"
    Then I can change:
      | what                                   |
      | Between any two commands               |
      | Before the same viewer can use another |
    When I set "Between any two commands" to "0"
    And I set "Before the same viewer can use another" to "0"
    And I press "Save"
    Then "When it runs" doesn't say "every command"
