Feature: Going live and ending the stream with a show

  Background:
    Given everything the pre-show check looks at is fine
    And my show "Friday" has the parts:
      | part          | scene         |
      | Starting soon | Starting soon |
      | Ending        | Ending        |

  Rule: Going live

    @core @show/go-live-is-off-at-first @52/go-live-from-panel
    Scenario: A new show never touches the stream, until I turn it on, and then it asks first
      Given I am not live
      When I press "Start show"
      Then the show is in the part "Starting soon"
      And I am not asked anything
      And OBS is told to "Start Streaming" 0 times
      When I press "End show"
      And I answer "End show"
      And I turn on "Start show also goes live in OBS"
      And I press "Start show"
      Then I am asked "Go live on Twitch now?"
      And OBS is told to "Start Streaming" 0 times
      When I answer "Not now"
      Then no show is running
      And I am not live
      And nothing changes in OBS

    @core @show/answers-to-go-live
    Scenario: Go live puts the first scene on air before the stream starts, and I am asked again every time
      Given I am not live
      And "Start show also goes live in OBS" is on
      When I press "Start show"
      Then I am asked "Go live on Twitch now?"
      And nothing changes in OBS
      When I answer "Go live"
      Then OBS does these, in this order:
        | what                          |
        | Switch scene to Starting soon |
        | Start Streaming               |
      And the show is in the part "Starting soon"
      When my stream ends
      And I press "End show"
      And I answer "End show"
      And I press "Start show"
      Then I am asked "Go live on Twitch now?"
      When I answer "Start the show, not the stream"
      Then the show is in the part "Starting soon"
      And I am not live
      And OBS is told to "Start Streaming" 1 time

    @core @show/not-asked-to-go-live
    Scenario Outline: I am not asked when there is nothing to ask
      Given "Start show also goes live in OBS" is on
      And <how it is>
      When I press "Start show"
      Then the show is in the part "Starting soon"
      And I am not asked anything
      And OBS is told to "Start Streaming" 0 times

      Examples:
        | how it is         |
        | I am live         |
        | "Test mode" is on |

    @core @show/going-live-did-not-work
    Scenario Outline: When going live doesn't work, I am asked again and told why
      Given I am not live
      And "Start show also goes live in OBS" is on
      And OBS "<does>" when it is told to "Start Streaming"
      When I press "Start show"
      And I answer "Go live"
      And 20 seconds pass
      Then I am asked "Go live on Twitch now?"
      And I am told "<why>"
      And no show is running

      Examples:
        | does                   | why                                                                                |
        | closes                 | OBS isn't connected. Open OBS, then try again.                                     |
        | starts and stops again | OBS tried to go live and stopped again. Check its stream settings, then try again. |
        | does nothing           | OBS didn't go live within 20 seconds. Look at OBS: it may be asking you something. |

  Rule: Ending the stream

    @core @show/answers-to-end-the-stream
    Scenario: End show asks whether to end the stream as well, and each answer does what it says
      Given I am live
      And "Ending the show also ends the stream" is on
      And the show is in the part "Ending"
      When I press "End show"
      And I answer "Keep going"
      Then the show is in the part "Ending"
      And I am live
      When I press "End show"
      And I answer "End the show only"
      Then no show is running
      And I am live
      And OBS is told to "Stop Streaming" 0 times
      When I press "Start show"
      And I press "End show"
      Then I am asked "End the stream as well?"
      When I answer "End the stream"
      Then no show is running
      And OBS is told to "Stop Streaming" 1 time

    @core @show/live-by-my-own-hand @show/stream-stops-while-asked
    Scenario: The stream starting or stopping by other means answers the question
      Given I am not live
      And "Start show also goes live in OBS" is on
      And "Ending the show also ends the stream" is on
      When I press "Start show"
      Then I am asked "Go live on Twitch now?"
      When my stream starts
      Then "Go live on Twitch now?" closes
      And the show is in the part "Starting soon"
      When I press "End show"
      Then I am asked "End the stream as well?"
      When my stream ends
      Then "End the stream as well?" closes
      And no show is running
      And Activity says 'The show "Friday" ended, and the stream with it.'

    @core @show/obs-does-not-stop
    Scenario: When OBS doesn't stop, the show goes on and I am told
      Given I am live
      And "Ending the show also ends the stream" is on
      And OBS "does nothing" when it is told to "Stop Streaming"
      And the show is in the part "Ending"
      When I press "End show"
      And I answer "End the stream"
      And 20 seconds pass
      Then I am asked "End the stream as well?"
      And I am told "OBS is still streaming. Look at OBS: it may be asking you something, or still sending a delayed stream."
      And the show is in the part "Ending"

    @core @show/stream-from-another-pc
    Scenario: A stream from another PC is never offered to end
      Given I am live from another PC
      And "Ending the show also ends the stream" is on
      And the show is in the part "Ending"
      When I press "End show"
      Then no show is running
      And I am not asked anything
      And I am live

  Rule: What I read and see

    @screen @show/go-live-question-says-as-what @show/end-stream-question-counts-viewers
    Scenario: The questions say what I will be live as, and who is watching when I end it
      Given I am not live
      And 128 people are watching
      And "Start show also goes live in OBS" is on
      And "Ending the show also ends the stream" is on
      And the part "Starting soon" does:
        | what               | is                                 |
        | Switch scene       | Starting soon                      |
        | Title and category | Building the nether hub, Minecraft |
      When I open the dashboard
      And I press "Start show"
      Then the page says 'ShowSteward switches OBS to "Starting soon", then presses Start Streaming. You will be live as "Building the nether hub", in Minecraft.'
      When I answer "Go live"
      And 5 seconds pass
      And I press "End show"
      Then the page says "You are live with 128 viewers. Ending the stream presses Stop Streaming in OBS."

    @by-hand @to-build @52/really-live-and-ending @show/real-stream-goes-on
    Scenario: A real stream starts and ends with the show
      Given I am signed in to a Twitch account I can stream on, and both switches under "Going live" are on
      When I start the show with "Go live"
      Then viewers see "Starting soon" first, never another scene
      When I end the show with "End the show only"
      Then the stream goes on
      When I start the show again, and end it with "End the stream"
      Then OBS stops streaming once
