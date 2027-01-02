Feature: What I keep about viewers stays with me

  Background:
    Given I am signed in to Twitch

  @core @60/kept-out-of-files @66/kept-out-of-files
  Scenario Outline: A <file> has my roles, and nothing about who has them
    Given these people are on the Viewers page:
      | name       | your note        | roles  | streams chatted in | watch time | messages |
      | Kettle_Kat | Birthday 12 June | Friend | 9                  | 25 minutes | 12       |
    And I have the command "!hug", with:
      | what           | is     |
      | Or anyone with | Friend |
    When I save a "<file>"
    Then my role "Friend" is in the file "<file>"
    And the file "<file>" has none of these:
      | words                          |
      | Kettle_Kat                     |
      | Birthday 12 June               |
      | how long anybody watched       |
      | how many messages anybody sent |

    Examples:
      | file           |
      | set-up file    |
      | support bundle |

  @screen @60/rehearsal-keeps-nothing
  Scenario: Notes can't be changed during a rehearsal
    Given Kettle_Kat is on the Viewers page
    And I started a rehearsal
    When I open the Viewers page
    Then the page says "A rehearsal is running: notes and roles can't be changed until it ends."
    When I press "Kettle_Kat"
    Then Kettle_Kat's card opens
    And the page says "Nothing is kept during a rehearsal, notes included."
    And I can't type in "Your note"

  @core @66/no-roles-in-rehearsal
  Scenario: What a rehearsal keeps, and what it doesn't
    Given I have the role "Artist"
    And Kettle_Kat has the role "Friend"
    And I started a rehearsal
    When I give Kettle_Kat the role "Artist"
    Then I am told "Nothing is kept during a rehearsal, roles included. You can give roles when it ends."
    And Kettle_Kat is on the Viewers page with:
      | what  | is     |
      | Roles | Friend |
    When NewHere says "hello" in chat
    Then NewHere is on the Viewers page
    When I set "How long away" to "after 8 weeks away"
    And the pretend viewers chat
    And I end the rehearsal
    Then "How long away" is set to "after 8 weeks away"
    And only these people are on the Viewers page:
      | name       |
      | Kettle_Kat |
      | NewHere    |
