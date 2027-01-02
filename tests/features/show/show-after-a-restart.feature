Feature: A show that is running when something stops

  Background:
    Given my show "Friday" has the parts:
      | part          | scene         | says   | planned    |
      | Starting soon | Starting soon |        | 20 minutes |
      | Chat          | Chat          | Hello! | 20 minutes |
      | Gameplay      | Gameplay      |        | 20 minutes |
      | Ending        | Ending        |        | 20 minutes |

  Rule: ShowSteward closes and opens again

    @core @show/same-part-after-a-restart @show/restarted-with-time-run-out
    Scenario: The show is in the same part, does nothing twice, and moves one part on at most
      Given every part of the show "Friday" moves on by itself
      And the show has been in the part "Chat" for 5:00
      When ShowSteward restarts
      Then the show is in the part "Chat"
      And the part has 15 minutes left
      And ShowSteward has said "Hello!" in chat 1 time
      And nothing changes in OBS
      When I close ShowSteward
      And 1 hour passes
      And I start ShowSteward
      Then the show is in the part "Chat"
      And I have a minute to press "Stay here"
      When 1 minute passes
      Then the show is in the part "Gameplay"

    @core @show/cut-short-by-closing
    Scenario: What closing cut short is offered, never done by itself
      Given the part "Chat" does:
        | what                   | is     |
        | Send a message in chat | Hello! |
        | Switch scene           | Chat   |
      And I closed ShowSteward while the part "Chat" was saying "Hello!"
      When I start ShowSteward
      Then the show says this didn't work:
        | what                          | why                                                                     | button    |
        | The chat message wasn't sent. | ShowSteward closed while this was being done, so it may have been done. | Try again |
        | The scene didn't change.      | ShowSteward closed before this was done.                                | Try again |
      And nothing is said in chat
      And nothing changes in OBS

    @core @show/left-running-without-going-live @show/never-live-show-goes-on
    Scenario: Without a stream the show goes on, but one left running starts nothing hours later
      Given I am not live
      And the show is in the part "Chat"
      When 11 minutes pass
      Then the show is in the part "Chat"
      When I close ShowSteward
      And 20 hours pass
      And I start ShowSteward
      Then no show is running
      And ShowSteward has said "Hello!" in chat 1 time
      And nothing changes in OBS
      And Activity says 'The show "Friday" ended, as it was last running more than 2 hours ago.'

    @core @show/damaged-note-of-the-show
    Scenario: When the file that says where the show was is damaged, nothing is started again
      Given the show is in the part "Chat"
      And 1 minute passes
      And ShowSteward crashed
      And the file "show-now.json" is damaged
      When I start ShowSteward
      Then no show is running
      And Activity says 'The show "Friday" was not started again, as the file that says where it was is damaged.'

  Rule: The stream stops

    @core @show/stream-off-ends-the-show @show/short-drop-keeps-the-show @show/still-live-after-hours @52/whole-evening
    Scenario: The show lasts as long as the stream, and ends 10 minutes after it
      Given I am live
      And the show is in the part "Chat"
      When I close ShowSteward
      And 3 hours pass
      And I start ShowSteward
      Then the show is in the part "Chat"
      When OBS and Twitch can't be reached for 11 minutes
      Then the show is in the part "Chat"
      When my stream drops
      And my stream comes back within 10 minutes
      And 11 minutes pass
      Then the show is in the part "Chat"
      When my stream ends
      And 10 minutes pass
      Then no show is running
      And Activity says 'The show "Friday" ended, as the stream has been off for 10 minutes.'

    @core @show/losing-touch-is-not-the-end
    Scenario: When nobody can say whether the stream is on, the show goes on
      Given only OBS can say that I am live
      And the show is in the part "Chat"
      When OBS can't be reached
      And 11 minutes pass
      Then the show is in the part "Chat"
